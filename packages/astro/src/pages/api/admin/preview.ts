import type { APIRoute } from 'astro';
import { getCollection, getGlobal } from '@flexicms/core/flexi/config-helpers';
import { resolvePreviewUrl } from '@flexicms/core/flexi/preview';
import { getFlexicms } from '@flexicms/core/local-api';
import { getTokenCookie } from '@flexicms/core/auth/cookies';
import { jsonError } from '@flexicms/core/api/errors';
import type { FlexiCmsRequest } from '@flexicms/core/flexi/types';

/**
 * admin/preview/spec R4 — re-evaluación de la URL de Preview con el estado del
 * formulario sin guardar. Auth obligatoria (middleware de `/api/admin/*`), sin
 * access específico: el botón es un enlace y el contenido lo protege el
 * consumidor. La función de config nunca viaja al cliente.
 */
export const prerender = false;

function reply(url: string | null): Response {
	return new Response(JSON.stringify({ url }), {
		status: 200,
		headers: { 'Content-Type': 'application/json' },
	});
}

export const POST: APIRoute = async ({ request, locals }) => {
	if (!locals.user) return jsonError('Se requiere una sesión de Admin', 401);

	let payload: unknown;
	try {
		payload = await request.json();
	} catch {
		return jsonError('Invalid JSON body', 400);
	}
	if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) {
		return jsonError('El body debe ser un objeto JSON', 400);
	}

	const body = payload as Record<string, unknown>;
	const hasCollection = body.collection !== undefined;
	const hasGlobal = body.global !== undefined;
	if (hasCollection === hasGlobal) {
		return jsonError('Debe indicar exactamente uno de collection o global', 400);
	}
	if ((hasCollection && typeof body.collection !== 'string') || (hasGlobal && typeof body.global !== 'string')) {
		return jsonError('collection y global deben ser strings', 400);
	}
	if (body.id !== undefined && typeof body.id !== 'string' && typeof body.id !== 'number') {
		return jsonError('id debe ser string o number', 400);
	}
	if (body.locale !== undefined && typeof body.locale !== 'string') {
		return jsonError('locale debe ser un string', 400);
	}
	if (body.doc === null || typeof body.doc !== 'object' || Array.isArray(body.doc)) {
		return jsonError('doc debe ser un objeto', 400);
	}

	const flexicms = getFlexicms();
	const config = flexicms.config;
	const collection = hasCollection ? getCollection(config, body.collection as string) : undefined;
	const global = hasGlobal ? getGlobal(config, body.global as string) : undefined;
	if (!collection && !global) {
		return jsonError(hasCollection ? `Unknown collection: ${String(body.collection)}` : `Unknown global: ${String(body.global)}`, 404);
	}
	const admin = (collection?.admin ?? global?.admin) as Record<string, unknown> | undefined;
	if (typeof admin?.preview !== 'function') {
		return jsonError(hasCollection ? `La collection '${String(body.collection)}' no declara admin.preview` : `El global '${String(body.global)}' no declara admin.preview`, 404);
	}

	const locale = typeof body.locale === 'string' ? body.locale : undefined;
	const doc = body.doc as Record<string, unknown>;
	if (doc.id === undefined && body.id !== undefined) doc.id = body.id;
	const req = Object.assign(request, {
		flexicms,
		user: locals.user ?? null,
		routeParams: {},
		config,
		...(locale !== undefined ? { locale } : {}),
	}) as FlexiCmsRequest;

	const { url } = await resolvePreviewUrl({
		config,
		...(hasCollection ? { collection: body.collection as string } : { global: body.global as string }),
		doc,
		locale,
		req,
		token: getTokenCookie(request) ?? null,
	});
	// R4.3: se devuelve la URL sin resolver; quien renderiza aplica su origin.
	return reply(url);
};
