import { flexicmsConfig } from '../collections';
import type { Collection, FlexiCmsConfig } from '../flexi/types';
import { jsonError } from '../api/errors';
import { handleLocalError } from '../local-api/errors';
import type { FlexiCms } from '../local-api/types';
import { externalUploadURL, getStoredVariant, readUpload, signedUploadURL, uploadURL } from './runtime';
import { publicVariantFilename } from './image-processing';

export interface ServeUploadFileArgs {
	collection: Collection;
	config?: FlexiCmsConfig;
	flexicms: FlexiCms;
	id: string | number;
	filename?: string;
	request: Request;
	user: Record<string, unknown> | null | undefined;
}

const safeFilename = (value: unknown): string => {
	const filename = typeof value === 'string' && value.trim() ? value : 'download';
	return filename.replace(/[\r\n\0"\\]/g, '_').slice(0, 180);
};

export async function serveUploadFile(args: ServeUploadFileArgs): Promise<Response> {
	const { collection, flexicms, id, filename, request, user } = args;
	const config = args.config ?? flexicmsConfig;
	if (!collection.upload) return jsonError(`Collection "${collection.slug}" does not have uploads enabled.`, 404);

	try {
		const doc = await flexicms.findByID({
			collection: collection.slug,
			id,
			showHiddenFields: true,
			overrideAccess: false,
			user,
			req: request,
		});
		if (!doc || typeof doc.storageKey !== 'string' || !doc.storageKey) {
			return jsonError('The requested file was not found.', 404);
		}

		const url = new URL(request.url);
		const sizeName = url.searchParams.has('size') ? url.searchParams.get('size') ?? '' : undefined;
		const variant = sizeName === undefined ? undefined : getStoredVariant(doc, sizeName);
		if (sizeName !== undefined && !variant) return jsonError('The requested file size was not found.', 404);
		const target = variant ?? doc;
		if (typeof target.storageKey !== 'string' || !target.storageKey) return jsonError('The requested file size was not found.', 404);
		const originalFilename = typeof doc.filename === 'string' && doc.filename ? doc.filename : 'download';
		const currentFilename = sizeName === undefined
			? originalFilename
			: publicVariantFilename(originalFilename, String(target.filename ?? originalFilename), sizeName);

		const external = await externalUploadURL(collection, doc, target.storageKey);
		if (external) {
			if (filename !== undefined && filename !== currentFilename) {
				return new Response(null, {
					status: 308,
					headers: { Location: external, 'Cache-Control': 'no-store' },
				});
			}
			return new Response(null, {
				status: 302,
				headers: { Location: external, 'Cache-Control': 'no-store' },
			});
		}

		const signed = await signedUploadURL(collection, doc, target.storageKey, currentFilename, request);
		if (signed) {
			if (filename !== undefined && filename !== currentFilename) {
				const canonicalURL = await uploadURL(collection, doc, config, sizeName);
				if (!canonicalURL) return jsonError('The requested file was not found.', 404);
				return new Response(null, {
					status: 308,
					headers: { Location: canonicalURL, 'Cache-Control': 'no-store' },
				});
			}
			return new Response(null, {
				status: 302,
				headers: { Location: signed, 'Cache-Control': 'no-store' },
			});
		}

		const stored = await readUpload({
			collection,
			storageKey: target.storageKey,
			storageAdapter: typeof target.storageAdapter === 'string' ? target.storageAdapter : undefined,
			filename: currentFilename,
			mimeType: typeof target.mimeType === 'string' ? target.mimeType : undefined,
		});
		if (!stored) return jsonError('The requested file was not found.', 404);

		if (filename !== undefined && filename !== currentFilename) {
			try {
				await stored.stream.cancel();
			} catch {
				// The stream is unused because this request only canonicalizes the URL.
			}
			const canonicalURL = await uploadURL(collection, doc, config, sizeName);
			if (!canonicalURL) return jsonError('The requested file was not found.', 404);
			return new Response(null, {
				status: 308,
				headers: {
					Location: canonicalURL,
					'Cache-Control': 'no-store',
				},
			});
		}

		const contentType = stored.contentType && /^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+$/i.test(stored.contentType)
			? stored.contentType
			: 'application/octet-stream';
		const dispositionFilename = safeFilename(currentFilename);
		const headers = new Headers({
			'Content-Type': contentType,
			'Content-Disposition': `inline; filename="${dispositionFilename}"; filename*=UTF-8''${encodeURIComponent(dispositionFilename)}`,
			'X-Content-Type-Options': 'nosniff',
			'Cache-Control': 'private, no-cache',
		});
		if (stored.contentLength !== undefined) headers.set('Content-Length', String(stored.contentLength));
		if (stored.lastModified) headers.set('Last-Modified', stored.lastModified.toUTCString());
		return new Response(stored.stream, { status: 200, headers });
	} catch (error) {
		return handleLocalError({ error, config, collection, user, flexicms });
	}
}
