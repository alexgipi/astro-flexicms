import { getTokenCookie } from '@flexicms/core/auth/cookies';
import { resolveLivePreviewUrl } from '@flexicms/core/flexi/live-preview';
import { resolvePreviewHref } from '@flexicms/core/flexi/preview';
import { getFlexicms } from '@flexicms/core/local-api';
import type { FlexiCmsRequest } from '@flexicms/core/flexi/types';

export interface ServerLivePreviewArgs {
	collection?: string;
	global?: string;
	doc: Record<string, unknown>;
	locale?: string;
	request: Request;
	user: Record<string, unknown> | null;
}

/**
 * live-preview/spec R3.2: URL inicial del iframe resuelta en SSR (sin flicker).
 * La URL relativa se convierte a absoluta contra el origin de la petición y la
 * función de config nunca se serializa a la isla.
 */
export async function resolveServerLivePreview({
	collection,
	global,
	doc,
	locale,
	request,
	user,
}: ServerLivePreviewArgs): Promise<string | null> {
	const flexicms = getFlexicms();
	const req = Object.assign(request.clone(), {
		flexicms,
		user,
		routeParams: {},
		config: flexicms.config,
		...(locale !== undefined ? { locale } : {}),
	}) as FlexiCmsRequest;
	const { url } = await resolveLivePreviewUrl({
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
