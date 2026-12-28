import flexicmsConfig from '@flexicms/config';
import type { APIRoute } from 'astro';
import { getCollection } from '@flexicms/core/collections';
import { getFlexicms } from '@flexicms/core/local-api';
import { handleLocalError } from '@flexicms/core/local-api/errors';
import { parseWhere } from '@flexicms/core/parse-where';
import { jsonError } from '@flexicms/core/api/errors';
import { createHookContext } from '@flexicms/core/hooks/context';
import { localeParamsFromSearchParams } from '@flexicms/core/localization/rest';

export const prerender = false;

/** R1 — GET /api/{col}/count: delega en `flexicms.count` (`{ totalDocs }`). */
export const GET: APIRoute = async ({ params, url, locals }) => {
	const col = params.col;
	const collection = getCollection(col ?? '');
	if (!collection || !col) return jsonError(`Unknown collection: ${col ?? ''}`, 404);

	const parsedWhere = parseWhere(url.searchParams);
	if ('error' in parsedWhere) return jsonError(parsedWhere.error, 400);

	const hookContext = createHookContext();
	try {
		const flexicms = getFlexicms();
		const result = await flexicms.count({
			collection: col,
			where: parsedWhere.where,
			trash: url.searchParams.get('trash') === 'true',
			overrideAccess: false,
			user: locals.user,
			context: hookContext,
			// R7.2: locale validado (400 sin localization); el conteo no depende de él.
			...localeParamsFromSearchParams(url.searchParams),
		});
		return new Response(JSON.stringify(result), {
			status: 200,
			headers: { 'Content-Type': 'application/json' },
		});
	} catch (error) {
		return handleLocalError({ error, config: flexicmsConfig, collection, user: locals.user, context: hookContext, flexicms: getFlexicms() });
	}
};