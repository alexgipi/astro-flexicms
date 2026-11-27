import flexicmsConfig from '@flexicms/config';
import type { APIRoute } from 'astro';
import { getCollection } from '@flexicms/core/collections';
import { getFlexicms } from '@flexicms/core/local-api';
import { handleLocalError } from '@flexicms/core/local-api/errors';
import { jsonError } from '@flexicms/core/api/errors';
import { parseSortParam } from '@flexicms/core/parse-sort';
import { parseBooleanQueryParam } from '@flexicms/core/versions/rest';
import { parseWhere } from '@flexicms/core/parse-where';
import { createHookContext } from '@flexicms/core/hooks/context';
import { DEFAULT_LIMIT } from '@flexicms/core/pagination';
import { localeParamsFromSearchParams } from '@flexicms/core/localization/rest';

export const prerender = false;

export const GET: APIRoute = async ({ params, url, request, locals }) => {
	const slug = params.col ?? '';
	const collection = getCollection(slug);
	if (!collection) return jsonError(`Unknown collection: ${slug}`, 404);
	const integers = (name: string, fallback: number, min: number): number | Response => {
		const value = url.searchParams.get(name);
		if (value === null) return fallback;
		const parsed = Number(value);
		if (!Number.isSafeInteger(parsed) || parsed < min) return jsonError(`${name} debe ser un entero >= ${min}`, 400);
		return parsed;
	};
	const limit = integers('limit', DEFAULT_LIMIT, 1);
	if (limit instanceof Response) return limit;
	const page = integers('page', 1, 1);
	if (page instanceof Response) return page;
	const offset = url.searchParams.has('offset') ? integers('offset', 0, 0) : undefined;
	if (offset instanceof Response) return offset;
	const depth = integers('depth', flexicmsConfig.defaultDepth ?? 2, 0);
	if (depth instanceof Response) return depth;
	const where = parseWhere(url.searchParams);
	if ('error' in where) return jsonError(where.error, 400);
	const sortRaw = url.searchParams.getAll('sort').map((item) => item.trim()).filter(Boolean);
	const sort = sortRaw.length ? parseSortParam(sortRaw) : undefined;
	if (sort && 'error' in sort) return jsonError(sort.error, 400);
	const trash = parseBooleanQueryParam(url.searchParams, 'trash');
	if ('error' in trash) return jsonError(trash.error, 400);
	const context = createHookContext();
	try {
		const result = await getFlexicms().findVersions({
			collection: slug,
			trash: trash.value,
			where: where.where,
			...(sort && 'sort' in sort ? { sort: sort.sort } : {}),
			limit,
			page,
			...(typeof offset === 'number' ? { offset } : {}),
			depth,
			overrideAccess: false,
			user: locals.user,
			req: request,
			context,
			...localeParamsFromSearchParams(url.searchParams),
		});
		return new Response(JSON.stringify(result), { status: 200, headers: { 'Content-Type': 'application/json' } });
	} catch (error) {
		return handleLocalError({ error, config: flexicmsConfig, collection, user: locals.user, context, flexicms: getFlexicms() });
	}
};
