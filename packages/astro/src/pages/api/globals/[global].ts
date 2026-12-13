import flexicmsConfig from '@flexicms/config';
import type { APIRoute } from 'astro';
import { getGlobal } from '@flexicms/core/collections';
import { getFlexicms } from '@flexicms/core/local-api';
import { handleLocalError } from '@flexicms/core/local-api/errors';
import { parsePopulate, parseSelect } from '@flexicms/core/select';
import { parseJoins } from '@flexicms/core/parse-joins';
import { jsonError } from '@flexicms/core/api/errors';
import { tryDispatchCustom } from '@flexicms/core/api/custom-endpoints';
import { isJsonBody, overrideSearchParams, wantsGetOverride } from '@flexicms/core/api/method-override';
import { createHookContext } from '@flexicms/core/hooks/context';
import { parseAutosaveRevision, parseBooleanQueryParam } from '@flexicms/core/versions/rest';
import { localeParamsFromSearchParams } from '@flexicms/core/localization/rest';
import { parseOverrideLock } from '@flexicms/core/locks/rest';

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
	const draft = parseBooleanQueryParam(url.searchParams, 'draft');
	if ('error' in draft) return jsonError(draft.error, 400);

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
			draft: draft.value,
			depth,
			select: parsedSelect.select,
			populate: parsedPopulate.populate,
			joins: parsedJoins.joins,
			overrideAccess: false,
			user: locals.user,
			context: hookContext,
			...localeParamsFromSearchParams(url.searchParams),
		});
		return new Response(JSON.stringify(doc ?? null), {
			status: 200,
			headers: { 'Content-Type': 'application/json' },
		});
	} catch (error) {
		return handleLocalError({ error, config: flexicmsConfig, global, user: locals.user, context: hookContext, flexicms: getFlexicms() });
	}
};

/**
 * R4 — POST /api/globals/{global}: delega en `flexicms.updateGlobal` y devuelve
 * el doc en crudo.
 *
 * R34: con `X-Flexicms-HTTP-Method-Override: GET` la petición se trata como el
 * `GET` equivalente (los parámetros del body form-urlencoded se leen como query
 * string); sin la cabecera mantiene la semántica de update.
 */
export const POST: APIRoute = async (context) => {
	const { request, params, url, locals } = context;
	const slug = params.global;
	if (!slug) return jsonError('Missing parameters', 400);
	const global = getGlobal(slug);
	if (!global) return jsonError(`Unknown global: ${slug}`, 404);

	const custom = await tryDispatchCustom(getFlexicms(), flexicmsConfig, request, ['globals', slug], locals.user);
	if (custom) return custom;

	if (wantsGetOverride(request)) {
		if (isJsonBody(request)) {
			return jsonError(
				'El method override con application/json solo se admite en POST /api/{col}/{id} (R34)',
				400,
			);
		}
		const search = await overrideSearchParams(request, url);
		const target = new URL(`${url.pathname}${search.toString() ? `?${search}` : ''}`, url.origin);
		const headers = new Headers(request.headers);
		headers.delete('content-type');
		headers.delete('content-length');
		return GET({ ...context, url: target, request: new Request(target, { method: 'GET', headers }) });
	}
	const draft = parseBooleanQueryParam(url.searchParams, 'draft');
	if ('error' in draft) return jsonError(draft.error, 400);
	const autosave = parseBooleanQueryParam(url.searchParams, 'autosave');
	if ('error' in autosave) return jsonError(autosave.error, 400);
	const autosaveRevision = parseAutosaveRevision(request.headers, autosave.value);
	if ('error' in autosaveRevision) return jsonError(autosaveRevision.error, 400);

	let body: Record<string, unknown>;
	try {
		body = await request.json();
	} catch {
		return jsonError('Invalid JSON body', 400);
	}

	const publishAllLocales =
		url.searchParams.get('publish-all-locales') === 'true' ||
		body.publishAllLocales === true;
	const unpublishAllLocales =
		url.searchParams.get('unpublish-all-locales') === 'true' ||
		body.unpublishAllLocales === true;
	delete body.publishAllLocales;
	delete body.unpublishAllLocales;
	const overrideLock = parseOverrideLock(url.searchParams, body);
	if ('error' in overrideLock) return jsonError(overrideLock.error, 400);
	delete body.overrideLock;

	const hookContext = createHookContext();
	try {
		const flexicms = getFlexicms();
		const doc = await flexicms.updateGlobal({
			slug,
			data: body,
			draft: draft.value,
			autosave: autosave.value,
			autosaveRevision: autosaveRevision.value,
			overrideLock: overrideLock.value,
			overrideAccess: false,
			user: locals.user,
			req: request,
			context: hookContext,
			publishAllLocales,
			unpublishAllLocales,
			...localeParamsFromSearchParams(url.searchParams),
		});
		return new Response(JSON.stringify(doc), {
			status: 200,
			headers: { 'Content-Type': 'application/json' },
		});
	} catch (error) {
		return handleLocalError({ error, config: flexicmsConfig, global, user: locals.user, context: hookContext, flexicms: getFlexicms() });
	}
};
