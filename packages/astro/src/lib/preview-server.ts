import { getTokenCookie } from '@flexicms/core/auth/cookies';
import { resolvePreviewHref, resolvePreviewUrl } from '@flexicms/core/flexi/preview';
import { getFlexicms } from '@flexicms/core/local-api';
import type { FlexiCmsRequest } from '@flexicms/core/flexi/types';

export interface ServerPreviewArgs {
	collection?: string;
	global?: string;
	doc: Record<string, unknown>;
	locale?: string;
	request: Request;
	user: Record<string, unknown> | null;
}

/**
 * admin/preview/spec R3.2: resuelve la URL inicial del botón en servidor con
 * el doc guardado (SSR-first, sin flicker). La URL relativa se convierte a
 * absoluta contra el origin de la petición entrante (R2.1); `null` oculta el
 * botón. La función de config nunca se serializa a la isla.
 */
export async function resolveServerPreview({
	collection,
	global,
	doc,
	locale,
	request,
	user,
}: ServerPreviewArgs): Promise<string | null> {
	const flexicms = getFlexicms();
	const req = Object.assign(request.clone(), {
		flexicms,
		user,
		routeParams: {},
		config: flexicms.config,
		...(locale !== undefined ? { locale } : {}),
	}) as FlexiCmsRequest;
	const { url } = await resolvePreviewUrl({
		config: flexicms.config,
		...(collection !== undefined ? { collection } : {}),
		...(global !== undefined ? { global } : {}),
		doc,
		locale,
		req,
		token: getTokenCookie(request) ?? null,
	});
	return resolvePreviewHref(url, new URL(request.url).origin);
}
