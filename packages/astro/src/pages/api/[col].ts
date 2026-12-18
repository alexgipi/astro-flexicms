import flexicmsConfig from '@flexicms/config';
import type { APIRoute } from 'astro';
import type { ListOptions } from '@flexicms/db';
import { getCollection } from '@flexicms/core/collections';
import { isTreeSortActive, loadTreeLevels } from '@flexicms/core/admin/collection-tree';
import { getFlexicms } from '@flexicms/core/local-api';
import { handleLocalError } from '@flexicms/core/local-api/errors';
import { parseWhere } from '@flexicms/core/parse-where';
import { parseSortParam } from '@flexicms/core/parse-sort';
import { parseJoins } from '@flexicms/core/parse-joins';
import { knownColumns, parsePopulate, parseSelect } from '@flexicms/core/select';
import { SEARCH_TERM_MAX } from '@flexicms/core/search';
import { DEFAULT_LIMIT } from '@flexicms/core/pagination';
import { jsonError } from '@flexicms/core/api/errors';
import { tryDispatchCustom } from '@flexicms/core/api/custom-endpoints';
import { isJsonBody, overrideSearchParams, wantsGetOverride } from '@flexicms/core/api/method-override';
import { createHookContext } from '@flexicms/core/hooks/context';
import { parseUploadMultipart } from '@flexicms/core/uploads/multipart';
import { parseUploadEditsQuery } from '@flexicms/core/uploads/edits';
import { parseAutosaveRevision, parseBooleanQueryParam } from '@flexicms/core/versions/rest';
import { localeParamsFromSearchParams } from '@flexicms/core/localization/rest';
import { parseOverrideLock } from '@flexicms/core/locks/rest';
import { getAdminCollectionLabels, getAdminI18nPageContext, LANGUAGE_KEY } from '../../i18n';

export const prerender = false;

const MAX_LIMIT = 100;

const json = (data: unknown, status = 200): Response =>
	new Response(JSON.stringify(data), {
		status,
		headers: { 'Content-Type': 'application/json' },
	});

interface ParsedQuery {
	options: ListOptions;
	depth: number;
	page: number;
	limit: number;
	pagination: boolean;
}

const parseQuery = (params: URLSearchParams): ParsedQuery | { error: Response } => {
	const options: ListOptions = {};

	const depthRaw = params.get('depth');
	let depth = flexicmsConfig.defaultDepth ?? 2;
	if (depthRaw !== null) {
		const n = Number(depthRaw);
		if (!Number.isInteger(n) || n < 0) {
			return { error: jsonError('depth debe ser un entero >= 0', 400) };
		}
		depth = n;
	}

	const sortRaw = params
		.getAll('sort')
		.map((s) => s.trim())
		.filter((s) => s !== '');
	if (sortRaw.length > 0) {
		const parsedSort = parseSortParam(sortRaw);
		if ('error' in parsedSort) return { error: jsonError(parsedSort.error, 400) };
		options.sort = parsedSort.sort;
	}

	let limit = DEFAULT_LIMIT;
	const limitRaw = params.get('limit');
	if (limitRaw !== null) {
		const n = Number(limitRaw);
		if (!Number.isInteger(n) || n < 0) {
			return { error: jsonError('limit debe ser un entero >= 0', 400) };
		}
		limit = Math.min(n, MAX_LIMIT);
	}

	let page = 1;
	const pageRaw = params.get('page');
	if (pageRaw !== null) {
		const n = Number(pageRaw);
		if (!Number.isInteger(n) || n < 1) {
			return { error: jsonError('page debe ser un entero >= 1', 400) };
		}
		page = n;
	}

	const offsetRaw = params.get('offset');
	if (offsetRaw !== null) {
		const n = Number(offsetRaw);
		if (!Number.isInteger(n) || n < 0) {
			return { error: jsonError('offset debe ser un entero >= 0', 400) };
		}
		options.offset = n;
	}

	const whereParsed = parseWhere(params);
	if ('error' in whereParsed) return { error: jsonError(whereParsed.error, 400) };
	options.where = whereParsed.where;

	let pagination = true;
	const paginationRaw = params.get('pagination');
	if (paginationRaw !== null) {
		pagination = paginationRaw !== 'false';
	}
	if (!pagination && limitRaw === null) limit = 0;
	if (limit === 0) pagination = false;

	return { options, depth, page, limit, pagination };
};

const parseBody = async (request: Request): Promise<{ body: Record<string, unknown> } | { error: Response }> => {
	try {
		const body = await request.json();
		if (typeof body !== 'object' || body === null || Array.isArray(body)) {
			return { error: jsonError('El body debe ser un objeto JSON', 400) };
		}
		return { body: body as Record<string, unknown> };
	} catch {
		return { error: jsonError('Invalid JSON body', 400) };
	}
};

/**
 * R1 — GET /api/{col}: delega en `flexicms.find` (spec local-api L33). La capa
 * REST conserva el parsing de query (sort explícito, clamp de `limit` a MAX_LIMIT,
 * pagination) y las respuestas de error; la Local API elige defaultSort, rank manual
 * o createdAt como sort efectivo y ejecuta el pipeline.
 */
export const GET: APIRoute = async ({ params, url, request, locals }) => {
	const col = params.col;
	const collection = getCollection(col ?? '');
	if (!collection || !col) {
		const custom = await tryDispatchCustom(getFlexicms(), flexicmsConfig, request, [col ?? ''], locals.user);
		if (custom) return custom;
		return jsonError(`Unknown collection: ${col ?? ''}`, 404);
	}

	const parsed = parseQuery(url.searchParams);
	if ('error' in parsed) return parsed.error;
	const draft = parseBooleanQueryParam(url.searchParams, 'draft');
	if ('error' in draft) return jsonError(draft.error, 400);

	const invalidSort = parsed.options.sort?.find((key) => !knownColumns(collection).includes(key.field));
	if (invalidSort) return jsonError(`sort inválido: campo '${invalidSort.field}' no existe`, 400);

	const parsedSelect = parseSelect(url.searchParams);
	if ('error' in parsedSelect) return jsonError(parsedSelect.error, 400);
	const parsedPopulate = parsePopulate(url.searchParams);
	if ('error' in parsedPopulate) return jsonError(parsedPopulate.error, 400);
	const parsedJoins = parseJoins(url.searchParams);
	if ('error' in parsedJoins) return jsonError(parsedJoins.error, 400);

	const searchRaw = url.searchParams.get('search');
	const search =
		searchRaw !== null && searchRaw.trim() !== '' ? searchRaw.trim().slice(0, SEARCH_TERM_MAX) : undefined;

	const hookContext = createHookContext();
	try {
		const flexicms = getFlexicms();
		const result = await flexicms.find({
			collection: col,
			where: parsed.options.where,
			sort: parsed.options.sort,
			limit: parsed.limit,
			page: parsed.page,
			offset: parsed.options.offset,
			pagination: parsed.pagination,
			select: parsedSelect.select,
			populate: parsedPopulate.populate,
			joins: parsedJoins.joins,
			depth: parsed.depth,
			search,
			draft: draft.value,
			trash: url.searchParams.get('trash') === 'true',
			overrideAccess: false,
			user: locals.user,
			req: request,
			context: hookContext,
			...localeParamsFromSearchParams(url.searchParams),
		});
		const treeLevels = isTreeSortActive(collection, parsed.options.sort !== undefined) && url.searchParams.get('tree') === 'true'
			? await loadTreeLevels(flexicms, collection, { user: locals.user, req: request })
			: undefined;
		return json(treeLevels ? { ...result, treeLevels } : result);
	} catch (error) {
		return handleLocalError({ error, config: flexicmsConfig, collection, user: locals.user, context: hookContext, flexicms: getFlexicms() });
	}
};

/**
 * R1 — POST /api/{col}: delega en `flexicms.create` y conserva la envoltura
 * `{ message, doc }` (201).
 *
 * R34: con `X-Flexicms-HTTP-Method-Override: GET` la petición se trata como el
 * `GET` equivalente (los parámetros del body form-urlencoded se leen como query
 * string). El JSON solo se admite en findByID (`[col]/[id].ts`).
 */
export const POST: APIRoute = async (context) => {
	const { request, params, url, locals, cookies } = context;
	const col = params.col;
	const collection = getCollection(col ?? '');
	if (!collection || !col) {
		const custom = await tryDispatchCustom(getFlexicms(), flexicmsConfig, request, [col ?? ''], locals.user);
		if (custom) return custom;
		return jsonError(`Unknown collection: ${col ?? ''}`, 404);
	}

	if (wantsGetOverride(request)) {
		if (isJsonBody(request)) {
			return jsonError(
				'El method override con application/json solo se admite en POST /api/{col}/{id} (R34)',
				400,
			);
		}
		const search = await overrideSearchParams(request, url);
		const target = new URL(`${url.pathname}${search.toString() ? `?${search}` : ''}`, url.origin);
		// El `req` que ven hooks/access debe ser el de la lectura efectiva (GET),
		// sin las cabeceras del body que ya se consumió.
		const headers = new Headers(request.headers);
		headers.delete('content-type');
		headers.delete('content-length');
		return GET({ ...context, url: target, request: new Request(target, { method: 'GET', headers }) });
	}
	const draft = parseBooleanQueryParam(url.searchParams, 'draft');
	if ('error' in draft) return jsonError(draft.error, 400);
	let uploadEdits: import('@flexicms/core/uploads/edits').UploadEdits | undefined;
	try {
		uploadEdits = parseUploadEditsQuery(url.searchParams);
	} catch (error) {
		return handleLocalError({ error, config: flexicmsConfig, collection, user: locals.user, flexicms: getFlexicms() });
	}

	let body: Record<string, unknown>;
	let file: import('@flexicms/core/flexi/types').UploadFileInput | undefined;
	if ((request.headers.get('content-type') ?? '').toLowerCase().startsWith('multipart/form-data')) {
		try {
			({ data: body, file } = await parseUploadMultipart(request, flexicmsConfig));
		} catch (error) {
			return handleLocalError({ error, config: flexicmsConfig, collection, user: locals.user, flexicms: getFlexicms() });
		}
	} else {
		const parsedBody = await parseBody(request);
		if ('error' in parsedBody) return parsedBody.error;
		body = parsedBody.body;
	}

	const hookContext = createHookContext();
	try {
		const flexicms = getFlexicms();
		const doc = await flexicms.create({
			collection: col,
			data: body,
			draft: draft.value,
			file,
			...(uploadEdits ? { uploadEdits } : {}),
			overrideAccess: false,
			user: locals.user,
			req: request,
			context: hookContext,
			...localeParamsFromSearchParams(url.searchParams),
		});
		const { language } = getAdminI18nPageContext(cookies.get(LANGUAGE_KEY)?.value, flexicmsConfig);
		const labels = getAdminCollectionLabels(collection, language, flexicmsConfig);
		return json({ message: `${labels.singular} successfully created.`, doc }, 201);
	} catch (error) {
		return handleLocalError({ error, config: flexicmsConfig, collection, user: locals.user, context: hookContext, flexicms: getFlexicms() });
	}
};

/** R1 — PATCH /api/{col}: delega en `flexicms.update` por `where` (multi-doc `{ docs, errors }`). */
export const PATCH: APIRoute = async ({ request, params, url, locals }) => {
	const col = params.col;
	const collection = getCollection(col ?? '');
	if (!collection || !col) {
		const custom = await tryDispatchCustom(getFlexicms(), flexicmsConfig, request, [col ?? ''], locals.user);
		if (custom) return custom;
		return jsonError(`Unknown collection: ${col ?? ''}`, 404);
	}

	let body: Record<string, unknown>;
	let file: import('@flexicms/core/flexi/types').UploadFileInput | undefined;
	if ((request.headers.get('content-type') ?? '').toLowerCase().startsWith('multipart/form-data')) {
		try {
			({ data: body, file } = await parseUploadMultipart(request, flexicmsConfig));
		} catch (error) {
			return handleLocalError({ error, config: flexicmsConfig, collection, user: locals.user, flexicms: getFlexicms() });
		}
	} else {
		const parsedBody = await parseBody(request);
		if ('error' in parsedBody) return parsedBody.error;
		body = parsedBody.body;
	}
	const parsedWhere = parseWhere(url.searchParams);
	if ('error' in parsedWhere) return jsonError(parsedWhere.error, 400);
	const draft = parseBooleanQueryParam(url.searchParams, 'draft');
	if ('error' in draft) return jsonError(draft.error, 400);
	// trash: true incluye documentos en papelera (DELETE ya lo usa para el modo; en PATCH significa "alcanzar trashed"),
	const trash = parseBooleanQueryParam(url.searchParams, 'trash');
	if ('error' in trash) return jsonError(trash.error, 400);
	const autosave = parseBooleanQueryParam(url.searchParams, 'autosave');
	if ('error' in autosave) return jsonError(autosave.error, 400);
	const autosaveRevision = parseAutosaveRevision(request.headers, autosave.value);
	if ('error' in autosaveRevision) return jsonError(autosaveRevision.error, 400);
	let uploadEdits: import('@flexicms/core/uploads/edits').UploadEdits | undefined;
	try {
		uploadEdits = parseUploadEditsQuery(url.searchParams);
	} catch (error) {
		return handleLocalError({ error, config: flexicmsConfig, collection, user: locals.user, flexicms: getFlexicms() });
	}
	const overrideLock = parseOverrideLock(url.searchParams, body);
	if ('error' in overrideLock) return jsonError(overrideLock.error, 400);
	delete body.overrideLock;

	const hookContext = createHookContext();
	try {
		const flexicms = getFlexicms();
		const result = await flexicms.update({
			collection: col,
			where: parsedWhere.where,
			overrideLock: overrideLock.value,
			data: body,
			trash: trash.value,
			draft: draft.value,
			autosave: autosave.value,
			autosaveRevision: autosaveRevision.value,
			file,
			...(uploadEdits ? { uploadEdits } : {}),
			overrideAccess: false,
			user: locals.user,
			req: request,
			context: hookContext,
			...localeParamsFromSearchParams(url.searchParams),
		});
		return json(result);
	} catch (error) {
		return handleLocalError({ error, config: flexicmsConfig, collection, user: locals.user, context: hookContext, flexicms: getFlexicms() });
	}
};

/** R1 — DELETE /api/{col}: delega en `flexicms.delete` por `where` (multi-doc `{ docs, errors }`). */
export const DELETE: APIRoute = async ({ params, url, request, locals }) => {
	const col = params.col;
	const collection = getCollection(col ?? '');
	if (!collection || !col) {
		const custom = await tryDispatchCustom(getFlexicms(), flexicmsConfig, request, [col ?? ''], locals.user);
		if (custom) return custom;
		return jsonError(`Unknown collection: ${col ?? ''}`, 404);
	}

	const parsedWhere = parseWhere(url.searchParams);
	if ('error' in parsedWhere) return jsonError(parsedWhere.error, 400);
	let trash: boolean | undefined;
	let lockBody: Record<string, unknown> | undefined;
	if ((request.headers.get('content-type') ?? '').toLowerCase().includes('application/json')) {
		let body: unknown;
		try {
			body = await request.json();
		} catch {
			return jsonError('Invalid JSON body', 400);
		}
		if (!body || typeof body !== 'object' || Array.isArray(body)) return jsonError('El body debe ser un objeto JSON', 400);
		const requestedTrash = (body as Record<string, unknown>).trash;
		if (requestedTrash !== undefined && typeof requestedTrash !== 'boolean') return jsonError('trash debe ser boolean', 400);
		trash = requestedTrash as boolean | undefined;
		lockBody = body as Record<string, unknown>;
	}
	const overrideLock = parseOverrideLock(url.searchParams, lockBody);
	if ('error' in overrideLock) return jsonError(overrideLock.error, 400);

	const hookContext = createHookContext();
	try {
		const flexicms = getFlexicms();
		const result = await flexicms.delete({
			collection: col,
			where: parsedWhere.where,
			trash,
			overrideLock: overrideLock.value,
			overrideAccess: false,
			user: locals.user,
			context: hookContext,
		});
		return json(result);
	} catch (error) {
		return handleLocalError({ error, config: flexicmsConfig, collection, user: locals.user, context: hookContext, flexicms: getFlexicms() });
	}
};
