import flexicmsConfig from '@flexicms/config';
import type { APIRoute } from 'astro';
import { getGlobal } from '@flexicms/core/collections';
import { getFlexicms } from '@flexicms/core/local-api';
import { handleLocalError } from '@flexicms/core/local-api/errors';
import { jsonError } from '@flexicms/core/api/errors';
import { parseSortParam } from '@flexicms/core/parse-sort';
import { parseWhere } from '@flexicms/core/parse-where';
import { createHookContext } from '@flexicms/core/hooks/context';
import { DEFAULT_LIMIT } from '@flexicms/core/pagination';
import { localeParamsFromSearchParams } from '@flexicms/core/localization/rest';

export const prerender = false;

export const GET: APIRoute = async ({ params, url, request, locals }) => {
	const slug = params.global ?? '';
	const global = getGlobal(slug);
	if (!global) return jsonError(`Unknown global: ${slug}`, 404);
	const integer = (name: string, fallback: number, min: number): number | Response => {
		const raw = url.searchParams.get(name);
		if (raw === null) return fallback;
		const value = Number(raw);
		if (!Number.isSafeInteger(value) || value < min) return jsonError(`${name} debe ser un entero >= ${min}`, 400);
		return value;
	};
	const limit = integer('limit', DEFAULT_LIMIT, 1);
	if (limit instanceof Response) return limit;
	const page = integer('page', 1, 1);
	if (page instanceof Response) return page;
	const offset = url.searchParams.has('offset') ? integer('offset', 0, 0) : undefined;
	if (offset instanceof Response) return offset;
	const depth = integer('depth', flexicmsConfig.defaultDepth ?? 2, 0);
	if (depth instanceof Response) return depth;
	const where = parseWhere(url.searchParams);
	if ('error' in where) return jsonError(where.error, 400);
	const sortRaw = url.searchParams.getAll('sort').map((item) => item.trim()).filter(Boolean);
	const sort = sortRaw.length ? parseSortParam(sortRaw) : undefined;
	if (sort && 'error' in sort) return jsonError(sort.error, 400);
	const context = createHookContext();
	try {
		const result = await getFlexicms().findGlobalVersions({
			slug,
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
		return handleLocalError({ error, config: flexicmsConfig, global, user: locals.user, context, flexicms: getFlexicms() });
	}
};
