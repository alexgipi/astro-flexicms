import flexicmsConfig from '../../../../../../flexicms.config';
import type { APIRoute } from 'astro';
import { getFlexicms } from '../../../../../lib/local-api';
import { getCollection } from '../../../../../lib/collections';
import { serveUploadFile } from '../../../../../lib/uploads/endpoint';
import { jsonError } from '../../../../../lib/api/errors';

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
