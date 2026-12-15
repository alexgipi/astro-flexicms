import type { APIRoute } from 'astro';
import { resolveLivePreviewConfig } from '@flexicms/core/flexi/config-helpers';
import { resolveLivePreviewUrl } from '@flexicms/core/flexi/live-preview';
import { getFlexicms } from '@flexicms/core/local-api';
import { getTokenCookie } from '@flexicms/core/auth/cookies';
import { jsonError } from '@flexicms/core/api/errors';
import type { FlexiCmsRequest } from '@flexicms/core/flexi/types';

/**
 * live-preview/spec R2 — re-evaluación de la URL del iframe con el estado del
 * formulario sin guardar. Auth obligatoria (middleware de `/api/admin/*`); la
 * función de config se evalúa solo aquí y nunca viaja al cliente.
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
	const slug = hasCollection ? body.collection as string : body.global as string;
	if (!resolveLivePreviewConfig(config, slug)) {
		return jsonError(
			hasCollection
				? `La collection '${slug}' no declara admin.livePreview`
				: `El global '${slug}' no declara admin.livePreview`,
			404,
		);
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

	const { url } = await resolveLivePreviewUrl({
		config,
		...(hasCollection ? { collection: slug } : { global: slug }),
		doc,
		locale,
		req,
		token: getTokenCookie(request) ?? null,
	});
	// R2.4: se devuelve la URL sin resolver; el panel aplica su origin.
	return reply(url);
};
