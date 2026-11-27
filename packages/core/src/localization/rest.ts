/**
 * Parsing de query params de localización para las rutas REST
 * (localization/spec R7.2): `?locale=` y `?fallback-locale=`.
 *
 * La validación de códigos vive en la Local API (`resolveLocaleContext`), punto
 * único para REST y Local, de modo que los errores (R7.4 incluido) sean
 * idénticos en ambas superficies y salgan como 400 de `handleLocalError`.
 */

export interface LocaleQueryParams {
	locale?: string;
	fallbackLocale?: string;
}

export function localeParamsFromSearchParams(params: URLSearchParams): LocaleQueryParams {
	const locale = params.get('locale');
	const fallback = params.get('fallback-locale');
	return {
		...(locale !== null ? { locale } : {}),
		...(fallback !== null ? { fallbackLocale: fallback } : {}),
	};
}
