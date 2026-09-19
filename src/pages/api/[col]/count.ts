import flexicmsConfig from '../../../../flexicms.config';
import { ensureSchema, getCollection, getDb } from '../../../lib/collections';
import { parseWhere } from '../../../lib/parse-where';
import { resolveNestedWhere } from '../../../lib/nested-where';
import type { APIRoute } from 'astro';
import { forbiddenResponse, jsonError } from '../../../lib/api/errors';
import { respondDbError } from '../../../lib/db/errors';
import {
	buildAccessRequest,
	mergeWhere,
	resolveAccess,
} from '../../../lib/access';

export const prerender = false;

export const GET: APIRoute = async ({ params, url, locals }) => {
	const col = params.col;
	const collection = getCollection(col ?? '');
	if (!collection || !col) return jsonError(`Unknown collection: ${col ?? ''}`, 404);

	const parsedWhere = parseWhere(url.searchParams);
	if ('error' in parsedWhere) return jsonError(parsedWhere.error, 400);

	try {
		const accessReq = buildAccessRequest(collection, locals.user, flexicmsConfig);
		const readResolution = await resolveAccess({ owner: collection, operation: 'read', req: accessReq });
		if (readResolution === false) return forbiddenResponse();

		const effectiveWhere =
			readResolution === true ? parsedWhere.where : mergeWhere(parsedWhere.where, readResolution);

		await ensureSchema();
		const resolvedWhere = await resolveNestedWhere(col, effectiveWhere);
		if ('error' in resolvedWhere) return jsonError(resolvedWhere.error, 400);
		const totalDocs = await getDb().count(col, resolvedWhere.where);
		return new Response(JSON.stringify({ totalDocs }), {
			status: 200,
			headers: { 'Content-Type': 'application/json' },
		});
	} catch (error) {
		return respondDbError(error);
	}
};