import flexicmsConfig from '../../../../flexicms.config';
import type { APIRoute } from 'astro';
import { getGlobal } from '../../../lib/collections';
import { getFlexicms } from '../../../lib/local-api';
import { handleLocalError } from '../../../lib/local-api/errors';
import { parsePopulate, parseSelect } from '../../../lib/select';
import { parseJoins } from '../../../lib/parse-joins';
import { jsonError } from '../../../lib/api/errors';
import { tryDispatchCustom } from '../../../lib/api/custom-endpoints';
import { createHookContext } from '../../../lib/hooks/context';

export const prerender = false;

/**
 * R4 — GET /api/globals/{global}: delega en `flexicms.findGlobal`. La Local API
 * crea el registro con defaults si no existe (spec local-api L29). Conserva el
 * parsing de `depth`/`select`/`populate` y la respuesta en crudo.
 */
export const GET: APIRoute = async ({ params, url, request, locals }) => {
	const slug = params.global;
	if (!slug) return jsonError('Missing parameters', 400);
	const global = getGlobal(slug);
	if (!global) return jsonError(`Unknown global: ${slug}`, 404);

	const custom = await tryDispatchCustom(getFlexicms(), flexicmsConfig, request, ['globals', slug], locals.user);
	if (custom) return custom;

	const parsedSelect = parseSelect(url.searchParams);
	if ('error' in parsedSelect) return jsonError(parsedSelect.error, 400);
	const parsedPopulate = parsePopulate(url.searchParams);
	if ('error' in parsedPopulate) return jsonError(parsedPopulate.error, 400);
	const parsedJoins = parseJoins(url.searchParams);
	if ('error' in parsedJoins) return jsonError(parsedJoins.error, 400);

	const depthRaw = url.searchParams.get('depth');
	let depth = flexicmsConfig.defaultDepth ?? 2;
	if (depthRaw !== null) {
		const n = Number(depthRaw);
		if (!Number.isInteger(n) || n < 0) {
			return jsonError('depth debe ser un entero >= 0', 400);
		}
		depth = n;
	}

	const hookContext = createHookContext();
	try {
		const flexicms = getFlexicms();
		const doc = await flexicms.findGlobal({
			slug,
			depth,
			select: parsedSelect.select,
			populate: parsedPopulate.populate,
			joins: parsedJoins.joins,
			overrideAccess: false,
			user: locals.user,
			context: hookContext,
		});
		return new Response(JSON.stringify(doc ?? null), {
			status: 200,
			headers: { 'Content-Type': 'application/json' },
		});
	} catch (error) {
		return handleLocalError({ error, config: flexicmsConfig, global, user: locals.user, context: hookContext, flexicms: getFlexicms() });
	}
};

/** R4 — POST /api/globals/{global}: delega en `flexicms.updateGlobal` y devuelve el doc en crudo. */
export const POST: APIRoute = async ({ request, params, locals }) => {
	const slug = params.global;
	if (!slug) return jsonError('Missing parameters', 400);
	const global = getGlobal(slug);
	if (!global) return jsonError(`Unknown global: ${slug}`, 404);

	const custom = await tryDispatchCustom(getFlexicms(), flexicmsConfig, request, ['globals', slug], locals.user);
	if (custom) return custom;

	let body: Record<string, unknown>;
	try {
		body = await request.json();
	} catch {
		return jsonError('Invalid JSON body', 400);
	}

	const hookContext = createHookContext();
	try {
		const flexicms = getFlexicms();
		const doc = await flexicms.updateGlobal({
			slug,
			data: body,
			overrideAccess: false,
			user: locals.user,
			req: request,
			context: hookContext,
		});
		return new Response(JSON.stringify(doc), {
			status: 200,
			headers: { 'Content-Type': 'application/json' },
		});
	} catch (error) {
		return handleLocalError({ error, config: flexicmsConfig, global, user: locals.user, context: hookContext, flexicms: getFlexicms() });
	}
};