import flexicmsConfig from '@flexicms/config';
import type { APIRoute } from 'astro';
import { buildAccessRequest, resolveAccess } from '@flexicms/core/access';
import { jsonError } from '@flexicms/core/api/errors';
import { getCollection } from '@flexicms/core/collections';
import { parseDocumentID } from '@flexicms/core/custom-id';
import { createHookContext } from '@flexicms/core/hooks/context';
import { getFlexicms } from '@flexicms/core/local-api';
import { handleLocalError } from '@flexicms/core/local-api/errors';
import { fetchUploadFromURL } from '@flexicms/core/uploads/paste-url';

export const prerender = false;

export const GET: APIRoute = async ({ url, locals }) => {
	if (!locals.user) return jsonError('Se requiere una sesión de Admin', 401);
	const collectionSlug = url.searchParams.get('collection') ?? '';
	const collection = getCollection(collectionSlug);
	if (!collection) return jsonError(`Unknown collection: ${collectionSlug}`, 404);
	if (!collection.upload) return jsonError(`Collection "${collectionSlug}" does not have uploads enabled.`, 400);
	const upload = collection.upload === true ? {} : collection.upload;
	if (upload.pasteURL === false) return jsonError('Paste URL is disabled for this collection.', 400);
	const src = url.searchParams.get('src') ?? '';
	const idRaw = url.searchParams.get('id');
	const flexicms = getFlexicms();
	const context = createHookContext();
	const accessReq = buildAccessRequest(collection, locals.user, flexicmsConfig, context, flexicms);
	try {
		if (idRaw) {
			const id = parseDocumentID(collection, idRaw);
			const doc = await flexicms.findByID({
				collection: collection.slug,
				id,
				depth: 0,
				joins: false,
				overrideAccess: false,
				user: locals.user,
				context,
				disableErrors: true,
			});
			const allowed = await resolveAccess({
				owner: collection,
				operation: 'update',
				req: accessReq,
				id,
				doc: doc ?? undefined,
			});
			if (allowed !== true) return jsonError('You do not have permission to update this document.', 403);
		} else {
			const allowed = await resolveAccess({ owner: collection, operation: 'create', req: accessReq });
			if (allowed !== true) return jsonError('You do not have permission to create documents in this collection.', 403);
		}
		const file = await fetchUploadFromURL({ src, collection, config: flexicmsConfig });
		return new Response(new Blob([file.data as BlobPart], { type: file.mimeType }), {
			status: 200,
			headers: {
				'Content-Type': file.mimeType,
				'Content-Length': String(file.size),
				'Content-Disposition': `attachment; filename="${file.name.replace(/[\r\n\0"\\]/g, '_')}"`,
				'Cache-Control': 'no-store',
				'X-Content-Type-Options': 'nosniff',
			},
		});
	} catch (error) {
		return handleLocalError({ error, config: flexicmsConfig, collection, user: locals.user, flexicms });
	}
};
