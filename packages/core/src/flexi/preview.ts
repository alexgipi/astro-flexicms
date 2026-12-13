import type {
	FlexiCmsConfig,
	FlexiCmsRequest,
	PreviewFunction,
} from './types';

/**
 * Argumentos de `resolvePreviewUrl` (spec `admin/preview/` R2, R4). La función
 * de config se busca en `admin.preview` del collection/global indicado; `req`
 * es la petición en servidor con la Local API en `req.flexicms`.
 */
export interface ResolvePreviewUrlArgs {
	config: FlexiCmsConfig;
	collection?: string;
	global?: string;
	doc: Record<string, unknown>;
	locale?: string;
	req: FlexiCmsRequest;
	token: string | null;
}

export interface PreviewUrlResult {
	url: string | null;
}

function findPreviewFunction(
	config: FlexiCmsConfig,
	collection: string | undefined,
	global: string | undefined,
): PreviewFunction | undefined {
	if (collection !== undefined) {
		const preview = config.collections.find((item) => item.slug === collection)?.admin?.preview;
		return typeof preview === 'function' ? preview : undefined;
	}
	if (global !== undefined) {
		const preview = config.globals?.find((item) => item.slug === global)?.admin?.preview;
		return typeof preview === 'function' ? preview : undefined;
	}
	return undefined;
}

/**
 * Evalúa `admin.preview` en servidor. Nunca expone la función al cliente:
 * devuelve la URL tal cual la escribió el usuario (relativa o absoluta), y
 * `null` si la función no existe, devuelve `null`/`undefined` o falla. Los
 * errores se registran pero no rompen la vista de edición (R2.2/R2.3).
 */
export async function resolvePreviewUrl({
	config,
	collection,
	global,
	doc,
	locale,
	req,
	token,
}: ResolvePreviewUrlArgs): Promise<PreviewUrlResult> {
	const preview = findPreviewFunction(config, collection, global);
	if (!preview) return { url: null };
	try {
		const resolved = await preview(doc, {
			...(locale !== undefined ? { locale } : {}),
			req,
			token,
		});
		return { url: typeof resolved === 'string' ? resolved : null };
	} catch (error) {
		const owner = collection !== undefined ? `collection '${collection}'` : `global '${global}'`;
		console.warn(`FlexiCMS: admin.preview de ${owner} falló; se oculta el botón de Preview`, error);
		return { url: null };
	}
}

/**
 * Resuelve una URL relativa contra el origin de la petición para renderizar el
 * `href` (R2.1). Las URL absolutas se dejan intactas; `null` se propaga.
 */
export function resolvePreviewHref(url: string | null, origin: string): string | null {
	if (url === null) return null;
	try {
		return new URL(url, origin).toString();
	} catch {
		return null;
	}
}
