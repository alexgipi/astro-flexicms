import type { CustomEndpointMethod, Endpoint, FlexiCmsConfig, FlexiCmsRequest } from '../flexi/types';
import type { FlexiCms } from '../local-api/types';
import { getCollection, getGlobal } from '../collections';

/**
 * Custom endpoints (rest-api R30–R33): matchea `path` (con segmentos `:name`)
 * contra los segmentos restantes de la URL y captura los dinámicos en `routeParams`.
 * El primer endpoint que coincide (por `method` y shape del path) gana.
 */
export function matchCustomPath(
	endpoints: Endpoint[] | undefined,
	method: CustomEndpointMethod | string,
	segments: string[],
): { endpoint: Endpoint; routeParams: Record<string, string> } | null {
	for (const endpoint of endpoints ?? []) {
		if (endpoint.method !== method) continue;
		const parts = endpoint.path.split('/').filter(Boolean);
		if (parts.length !== segments.length) continue;
		const routeParams: Record<string, string> = {};
		let ok = true;
		for (let i = 0; i < parts.length; i++) {
			const part = parts[i];
			const seg = segments[i];
			if (part.startsWith(':')) routeParams[part.slice(1)] = decodeURIComponent(seg);
			else if (part !== seg) {
				ok = false;
				break;
			}
		}
		if (ok) return { endpoint, routeParams };
	}
	return null;
}

/**
 * Construye el `req` de tipo `FlexiCmsRequest` (añade `flexicms`, `config`, `user` y
 * `routeParams` al Web Request original) y ejecuta el handler. No autentica: `user`
 * es lo que dejó el middleware (null si guest); es responsabilidad del endpoint.
 */
export async function runEndpoint(
	flexicms: FlexiCms,
	config: FlexiCmsConfig,
	request: Request,
	endpoint: Endpoint,
	routeParams: Record<string, string>,
	user: Record<string, unknown> | null | undefined,
): Promise<Response> {
	const req = Object.assign(request, {
		flexicms,
		config,
		user: user ?? null,
		routeParams,
	}) as FlexiCmsRequest;
	return endpoint.handler(req);
}

/**
 * Despacho de custom endpoints por orden: global → colección → config, sobre los
 * segmentos REST (tras el prefijo `/api`). Devuelve la Response del handler si un
 * endpoint coincide; `null` si ninguno aplica (el caller sigue con la ruta built-in).
 */
export async function tryDispatchCustom(
	flexicms: FlexiCms,
	config: FlexiCmsConfig,
	request: Request,
	segments: string[],
	user: Record<string, unknown> | null | undefined,
): Promise<Response | null> {
	const method = request.method.toLowerCase() as CustomEndpointMethod;

	if (segments[0] === 'globals' && segments.length >= 2) {
		const global = getGlobal(segments[1]);
		if (global) {
			const match = matchCustomPath(global.endpoints, method, segments.slice(2));
			if (match) return runEndpoint(flexicms, config, request, match.endpoint, match.routeParams, user);
		}
	}

	const collection = getCollection(segments[0] ?? '');
	if (collection) {
		const match = matchCustomPath(collection.endpoints, method, segments.slice(1));
		if (match) return runEndpoint(flexicms, config, request, match.endpoint, match.routeParams, user);
	}

	const match = matchCustomPath(config.endpoints, method, segments);
	if (match) return runEndpoint(flexicms, config, request, match.endpoint, match.routeParams, user);

	return null;
}

/**
 * Helper `addDataAndFileToRequest` (R33): lee el body y lo deja en `req.data`; si es
 * `multipart/form-data`, extrae el campo `file` como buffer en `req.file`.
 */
export async function addDataAndFileToRequest(req: FlexiCmsRequest): Promise<void> {
	const contentType = req.headers.get('content-type') ?? '';
	if (contentType.includes('multipart/form-data')) {
		const form = await req.formData();
		const data: Record<string, unknown> = {};
		let file: FlexiCmsRequest['file'];
		for (const [key, value] of form.entries()) {
			if (typeof value === 'string') {
				data[key] = value;
			} else {
				file = { name: value.name, size: value.size, mimeType: value.type, data: Buffer.from(await value.arrayBuffer()) };
			}
		}
		req.data = data;
		if (file) req.file = file;
		return;
	}
	try {
		req.data = (await req.json()) as Record<string, unknown>;
	} catch {
		req.data = {};
	}
}

/**
 * Helper `addLocalesToRequestFromData` (R33): rellena `req.locale`/`req.fallbackLocale`
 * desde `req.data` (no hay i18n todavía; se dejan sin valor si no vienen en el body).
 */
export async function addLocalesToRequestFromData(req: FlexiCmsRequest): Promise<void> {
	await addDataAndFileToRequest(req);
	const locale = req.data?.locale;
	const fallback = req.data?.fallbackLocale;
	req.locale = typeof locale === 'string' ? locale : undefined;
	req.fallbackLocale = typeof fallback === 'string' ? fallback : req.locale;
}

/**
 * Helper `headersWithCors` (R33): añade `Access-Control-Allow-Origin` según
 * `config.cors` (lista de orígenes o `['*']`). Los custom endpoints NO añaden CORS
 * por defecto; el handler lo aplica si lo necesita.
 */
export function headersWithCors(options: { headers?: Headers; req: FlexiCmsRequest }): Headers {
	const headers = options.headers ?? new Headers();
	const cors = options.req.config?.cors;
	if (!cors || cors.length === 0) return headers;
	const origin = options.req.headers.get('origin');
	const allow = cors.includes('*') ? '*' : origin && cors.includes(origin) ? origin : null;
	if (allow) headers.set('Access-Control-Allow-Origin', allow);
	return headers;
}