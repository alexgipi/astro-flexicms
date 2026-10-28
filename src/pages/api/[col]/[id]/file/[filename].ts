import flexicmsConfig from '../../../../../../flexicms.config';
import type { APIRoute } from 'astro';
import { getFlexicms } from '@flexicms/core/local-api';
import { getCollection } from '@flexicms/core/collections';
import { serveUploadFile } from '@flexicms/core/uploads/endpoint';
import { jsonError } from '@flexicms/core/api/errors';

export const prerender = false;

export const GET: APIRoute = async ({ params, request, locals }) => {
	const { col, id, filename } = params;
	if (!col || !id || filename === undefined) return jsonError('Missing parameters', 400);
	const collection = getCollection(col);
	if (!collection) return jsonError(`Unknown collection: ${col}`, 404);

	return serveUploadFile({
		collection,
		config: flexicmsConfig,
		flexicms: getFlexicms(),
		id,
		filename,
		request,
		user: locals.user,
	});
};
