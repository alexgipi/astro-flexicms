import flexicmsConfig from '@flexicms/config';
import type { APIRoute } from 'astro';
import type { Document } from '@flexicms/core/local-api/types';
import { ensureSchema, getCollection } from '@flexicms/core/collections';
import { getFlexicms } from '@flexicms/core/local-api';
import { handleLocalError } from '@flexicms/core/local-api/errors';
import { parsePopulate, parseSelect } from '@flexicms/core/select';
import { parseJoins } from '@flexicms/core/parse-joins';
import { jsonError } from '@flexicms/core/api/errors';
import { tryDispatchCustom } from '@flexicms/core/api/custom-endpoints';
import { isJsonBody, overrideJsonOptions, overrideSearchParams, wantsGetOverride } from '@flexicms/core/api/method-override';
import { createHookContext } from '@flexicms/core/hooks/context';
import { parseUploadMultipart } from '@flexicms/core/uploads/multipart';
import { parseUploadEditsQuery } from '@flexicms/core/uploads/edits';
import { parseAutosaveRevision, parseBooleanQueryParam } from '@flexicms/core/versions/rest';
import { localeParamsFromSearchParams } from '@flexicms/core/localization/rest';
import { parseDocumentID } from '@flexicms/core/custom-id';
import { parseOverrideLock } from '@flexicms/core/locks/rest';

export const prerender = false;

/** R2 — GET /api/{col}/{id}: delega en `flexicms.findByID`. Conserva el parsing
 * de `depth`/`select`/`populate` y la respuesta en crudo (sin envoltura). El
 * despacho de custom endpoints va ANTES del check de colección para permitir
 * endpoints de config con 2+ segmentos (`/api/hello/:name`, rest-api R30).
 */
export const GET: APIRoute = async ({ params, url, request, locals }) => {
	const { col, id } = params;
	if (!col || !id) return jsonError('Missing parameters', 400);

	const custom = await tryDispatchCustom(getFlexicms(), flexicmsConfig, request, [col, id], locals.user);
	if (custom) return custom;

	const collection = getCollection(col);
	if (!collection) return jsonError(`Unknown collection: ${col}`, 404);

	const parsedSelect = parseSelect(url.searchParams);
	if ('error' in parsedSelect) return jsonError(parsedSelect.error, 400);
	const parsedPopulate = parsePopulate(url.searchParams);
	if ('error' in parsedPopulate) return jsonError(parsedPopulate.error, 400);
	const parsedJoins = parseJoins(url.searchParams);
	if ('error' in parsedJoins) return jsonError(parsedJoins.error, 400);
	const draft = parseBooleanQueryParam(url.searchParams, 'draft');
	if ('error' in draft) return jsonError(draft.error, 400);
	const trash = parseBooleanQueryParam(url.searchParams, 'trash');
	if ('error' in trash) return jsonError(trash.error, 400);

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
		const doc = await flexicms.findByID({
			collection: col,
			id: parseDocumentID(collection, id),
			depth,
			draft: draft.value,
			trash: trash.value,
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
		return handleLocalError({ error, config: flexicmsConfig, collection, user: locals.user, context: hookContext, flexicms: getFlexicms() });
	}
};

/**
 * R2/R34 — POST /api/{col}/{id}: solo existe para el method override
 * (`X-Flexicms-HTTP-Method-Override: GET`), que delega en el `GET` equivalente.
 * Es el único endpoint que además acepta el cuerpo como JSON (parity Payload):
 * las opciones se leen bajo la propiedad `data`. Sin la cabecera responde 405.
 */
export const POST: APIRoute = async (context) => {
	const { request, params, url, locals } = context;
	const { col, id } = params;
	if (!col || !id) return jsonError('Missing parameters', 400);

	const custom = await tryDispatchCustom(getFlexicms(), flexicmsConfig, request, [col, id], locals.user);
	if (custom) return custom;

	if (!wantsGetOverride(request)) {
		return jsonError(
			`Method Not Allowed: POST /api/${col}/${id} requiere la cabecera X-Flexicms-HTTP-Method-Override: GET`,
			405,
		);
	}

	const collection = getCollection(col);
	if (!collection) return jsonError(`Unknown collection: ${col}`, 404);

	if (!isJsonBody(request)) {
		const search = await overrideSearchParams(request, url);
		const target = new URL(`${url.pathname}${search.toString() ? `?${search}` : ''}`, url.origin);
		const headers = new Headers(request.headers);
		headers.delete('content-type');
		headers.delete('content-length');
		return GET({ ...context, url: target, request: new Request(target, { method: 'GET', headers }) });
	}

	// JSON: las opciones de lectura vienen bajo `data` (docs/rest-api/overview.mdx).
	const options = await overrideJsonOptions(request);
	if (options === 'invalid') return jsonError('Invalid JSON body: se espera { data: { ... } }', 400);

	const depthRaw = options.depth;
	let depth = flexicmsConfig.defaultDepth ?? 2;
	if (depthRaw !== undefined) {
		const n = Number(depthRaw);
		if (!Number.isInteger(n) || n < 0) return jsonError('depth debe ser un entero >= 0', 400);
		depth = n;
	}

	const hookContext = createHookContext();
	try {
		const flexicms = getFlexicms();
		const doc = await flexicms.findByID({
			collection: col,
			id: parseDocumentID(collection, id),
			depth,
			...(options.select !== undefined ? { select: options.select as Record<string, boolean> } : {}),
			...(options.joins !== undefined ? { joins: options.joins as never } : {}),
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
		return handleLocalError({ error, config: flexicmsConfig, collection, user: locals.user, context: hookContext, flexicms: getFlexicms() });
	}
};

/** R2 — PATCH /api/{col}/{id}: delega en `flexicms.update` por `id` y conserva la envoltura `{ message, doc }`. */
export const PATCH: APIRoute = async ({ request, params, url, locals }) => {
	const { col, id } = params;
	if (!col || !id) return jsonError('Missing parameters', 400);

	const custom = await tryDispatchCustom(getFlexicms(), flexicmsConfig, request, [col, id], locals.user);
	if (custom) return custom;

	const collection = getCollection(col);
	if (!collection) return jsonError(`Unknown collection: ${col}`, 404);
	const draft = parseBooleanQueryParam(url.searchParams, 'draft');
	if ('error' in draft) return jsonError(draft.error, 400);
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

	let body: Record<string, unknown>;
	let file: import('@flexicms/core/flexi/types').UploadFileInput | undefined;
	if ((request.headers.get('content-type') ?? '').toLowerCase().startsWith('multipart/form-data')) {
		try {
			({ data: body, file } = await parseUploadMultipart(request, flexicmsConfig));
		} catch (error) {
			return handleLocalError({ error, config: flexicmsConfig, collection, user: locals.user, flexicms: getFlexicms() });
		}
	} else {
		try {
			body = await request.json();
			if (typeof body !== 'object' || body === null || Array.isArray(body)) {
				return jsonError('El body debe ser un objeto JSON', 400);
			}
		} catch {
			return jsonError('Invalid JSON body', 400);
		}
	}

	const overrideLock = parseOverrideLock(url.searchParams, body);
	if ('error' in overrideLock) return jsonError(overrideLock.error, 400);
	delete body.overrideLock;

	if (body.restore === true) {
		const hookContext = createHookContext();
		try {
			const flexicms = getFlexicms();
			// `restore` es una operación de la Local API: corre access `delete`,
			// hooks, validación y versión. El handler no escribe la fila (S16).
			const doc = await flexicms.restore({
				collection: col,
				id: parseDocumentID(collection, id),
				restoreAsPublished: body.restoreAsPublished === true,
				overrideAccess: false,
				user: locals.user,
				req: request,
				context: hookContext,
			});
			return new Response(JSON.stringify({ message: 'Restored successfully.', doc }), {
				status: 200,
				headers: { 'Content-Type': 'application/json' },
			});
		} catch (error) {
			return handleLocalError({ error, config: flexicmsConfig, collection, user: locals.user, context: hookContext, flexicms: getFlexicms() });
		}
	}

	const publishAllLocales =
		url.searchParams.get('publish-all-locales') === 'true' ||
		body.publishAllLocales === true;
	const unpublishAllLocales =
		url.searchParams.get('unpublish-all-locales') === 'true' ||
		body.unpublishAllLocales === true;
	delete body.publishAllLocales;
	delete body.unpublishAllLocales;

	const hookContext = createHookContext();
	try {
		const flexicms = getFlexicms();
		const doc = (await flexicms.update({
			collection: col,
			id: parseDocumentID(collection, id),
			data: body,
			draft: draft.value,
			trash: trash.value,
			autosave: autosave.value,
			autosaveRevision: autosaveRevision.value,
			file,
			...(uploadEdits ? { uploadEdits } : {}),
			overrideLock: overrideLock.value,
			overrideAccess: false,
			user: locals.user,
			req: request,
			context: hookContext,
			publishAllLocales,
			unpublishAllLocales,
			...localeParamsFromSearchParams(url.searchParams),
		})) as Document;
		return new Response(JSON.stringify({ message: 'Updated successfully.', doc }), {
			status: 200,
			headers: { 'Content-Type': 'application/json' },
		});
	} catch (error) {
		return handleLocalError({ error, config: flexicmsConfig, collection, user: locals.user, context: hookContext, flexicms: getFlexicms() });
	}
};

/** R2 — DELETE /api/{col}/{id}: delega en `flexicms.delete` por `id` y devuelve el doc en crudo. */
export const DELETE: APIRoute = async ({ request, params, url, locals }) => {
	const { col, id } = params;
	if (!col || !id) return jsonError('Missing parameters', 400);

	const custom = await tryDispatchCustom(getFlexicms(), flexicmsConfig, request, [col, id], locals.user);
	if (custom) return custom;

	const collection = getCollection(col);
	if (!collection) return jsonError(`Unknown collection: ${col}`, 404);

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
		const responseDoc = (await flexicms.delete({
			collection: col,
			id: parseDocumentID(collection, id),
			trash,
			overrideLock: overrideLock.value,
			overrideAccess: false,
			user: locals.user,
			context: hookContext,
			...localeParamsFromSearchParams(url.searchParams),
		})) as Document;
		return new Response(JSON.stringify(responseDoc), {
			status: 200,
			headers: { 'Content-Type': 'application/json' },
		});
	} catch (error) {
		return handleLocalError({ error, config: flexicmsConfig, collection, user: locals.user, context: hookContext, flexicms: getFlexicms() });
	}
};
