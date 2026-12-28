import type { AdminLocaleClientConfig } from '../../localization';
import { documentItemUrl, type DocumentEndpointTarget } from './document-endpoints';

export interface ApiViewQueryOptions {
	depth: number;
	draft: boolean;
	locale?: string | null;
	trash?: boolean;
}

export interface ApiViewUrls {
	/** Ruta relativa same-origin usada por `fetch` y el enlace del Admin. */
	path: string;
	/** URL absoluta mostrada al usuario y copiada al portapapeles. */
	absoluteUrl: string;
}

/**
 * Construye la query del API URL con el orden de Payload:
 * `depth`, `draft`, `locale`, `trash`.
 */
export function buildApiViewSearchParams(options: ApiViewQueryOptions): URLSearchParams {
	const params = new URLSearchParams();
	const depth = Number.isFinite(options.depth) ? Math.max(0, Math.trunc(options.depth)) : 0;
	params.set('depth', String(depth));
	params.set('draft', String(Boolean(options.draft)));
	if (options.locale) params.set('locale', options.locale);
	if (options.trash !== undefined) params.set('trash', String(Boolean(options.trash)));
	return params;
}

export function buildApiViewUrl(
	target: DocumentEndpointTarget,
	origin: string,
	options: ApiViewQueryOptions,
): ApiViewUrls {
	const query = buildApiViewSearchParams({
		...options,
		trash: target.entity === 'collection' ? options.trash ?? false : undefined,
	}).toString();
	const path = `${documentItemUrl(target)}?${query}`;
	let absoluteUrl = path;
	if (origin) {
		try {
			absoluteUrl = new URL(path, origin).toString();
		} catch {
			absoluteUrl = path;
		}
	}
	return { path, absoluteUrl };
}

/**
 * Locale inicial del visor API: el locale activo del Admin si está permitido;
 * si no, el primero disponible (o el default de la config).
 */
export function initialApiViewLocale(localeConfig: AdminLocaleClientConfig | null): string {
	if (!localeConfig) return '';
	const codes = localeConfig.locales.map((locale) => locale.code);
	if (codes.includes(localeConfig.activeLocale)) return localeConfig.activeLocale;
	if (codes.includes(localeConfig.defaultLocale)) return localeConfig.defaultLocale;
	return codes[0] ?? '';
}
