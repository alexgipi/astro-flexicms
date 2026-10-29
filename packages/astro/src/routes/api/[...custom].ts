const flexicmsConfig = (globalThis as any).__flexicmsConfig;
import type { APIRoute } from 'astro';
import { getFlexicms } from '@flexicms/core/local-api';
import { tryDispatchCustom } from '@flexicms/core/api/custom-endpoints';
import { jsonError } from '@flexicms/core/api/errors';

export const prerender = false;

/**
 * Custom endpoints REST (R30–R33) con 3+ segmentos (`/api/globals/{slug}/...`,
 * `/api/{col}/{id}/...`). Las rutas con 1–2 segmentos se despachan desde
 * `[col].ts` / `[col]/[id].ts` / `globals/[global].ts` (precedencia de rutas Astro).
 */
export const ALL: APIRoute = async ({ request, url, locals }) => {
	const segments = url.pathname.split('/').filter(Boolean);
	const rest = segments[0] === 'api' ? segments.slice(1) : segments;

	const response = await tryDispatchCustom(getFlexicms(), flexicmsConfig, request, rest, locals.user);
	if (response) return response;

	return jsonError('Not Found', 404);
};