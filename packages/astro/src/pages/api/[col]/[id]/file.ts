import flexicmsConfig from '@flexicms/config';
import type { APIRoute } from 'astro';
import { getFlexicms } from '@flexicms/core/local-api';
import { getCollection } from '@flexicms/core/collections';
import { serveUploadFile } from '@flexicms/core/uploads/endpoint';
import { jsonError } from '@flexicms/core/api/errors';
import { handleLocalError } from '@flexicms/core/local-api/errors';
import { createHookContext } from '@flexicms/core/hooks/context';
import { parseDocumentID } from '@flexicms/core/custom-id';

export const prerender = false;

export const GET: APIRoute = async ({ params, request, locals }) => {
	const { col, id } = params;
	if (!col || !id) return jsonError('Missing parameters', 400);
	const collection = getCollection(col);
	if (!collection) return jsonError(`Unknown collection: ${col}`, 404);

	return serveUploadFile({
		collection,
		config: flexicmsConfig,
		flexicms: getFlexicms(),
		id: parseDocumentID(collection, id),
		request,
		user: locals.user,
	});
};

export const DELETE: APIRoute = async ({ params, request, locals }) => {
	const { col, id } = params;
	if (!col || !id) return jsonError('Missing parameters', 400);
	const collection = getCollection(col);
	if (!collection) return jsonError(`Unknown collection: ${col}`, 404);
	if (!collection.upload) return jsonError(`Collection "${col}" does not have uploads enabled.`, 400);

	const flexicms = getFlexicms();
	const context = createHookContext();
	try {
		const doc = await flexicms.removeUploadFile({
			collection: col,
			id: parseDocumentID(collection, id),
			overrideAccess: false,
			user: locals.user,
			req: request,
			context,
		});
		return new Response(JSON.stringify({ message: 'File removed successfully.', doc }), {
			status: 200,
			headers: { 'Content-Type': 'application/json' },
		});
	} catch (error) {
		return handleLocalError({ error, config: flexicmsConfig, collection, user: locals.user, context, flexicms });
	}
};
