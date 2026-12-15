import {
	getCollection,
	getGlobal,
	resolveLivePreviewConfig,
} from './config-helpers';
import type {
	FlexiCmsConfig,
	FlexiCmsRequest,
	LivePreviewUrlOptions,
} from './types';

export interface ResolveLivePreviewUrlArgs {
	config: FlexiCmsConfig;
	collection?: string;
	global?: string;
	doc: Record<string, unknown>;
	locale?: string;
	req: FlexiCmsRequest;
	token: string | null;
}

export interface LivePreviewUrlResult {
	url: string | null;
}

/**
 * live-preview/spec R2: evalúa la URL del frontend en servidor. La función de
 * config nunca se serializa al cliente; el endpoint interno es la única vía de
 * re-evaluación. Igual que `admin/preview/`, un fallo se convierte en `null`
 * (botón/panel oculto) con warning, sin romper la edición.
 */
export async function resolveLivePreviewUrl({
	config,
	collection,
	global,
	doc,
	locale,
	req,
	token,
}: ResolveLivePreviewUrlArgs): Promise<LivePreviewUrlResult> {
	const slug = collection ?? global;
	if (slug === undefined) return { url: null };
	const resolved = resolveLivePreviewConfig(config, slug);
	if (!resolved || resolved.url === undefined) return { url: null };
	if (typeof resolved.url === 'string') return { url: resolved.url };
	const owner = collection !== undefined
		? `collection '${collection}'`
		: `global '${global}'`;
	try {
		const options: LivePreviewUrlOptions = {
			data: doc,
			...(locale !== undefined ? { locale } : {}),
			req,
			token,
			...(collection !== undefined
				? { collectionConfig: getCollection(config, collection) }
				: {}),
			...(global !== undefined ? { globalConfig: getGlobal(config, global) } : {}),
		};
		const url = await resolved.url(options);
		return { url: typeof url === 'string' && url !== '' ? url : null };
	} catch (error) {
		console.warn(`FlexiCMS: admin.livePreview.url de ${owner} falló; se oculta el panel`, error);
		return { url: null };
	}
}
