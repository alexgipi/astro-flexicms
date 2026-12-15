import type { FlexiCmsConfig } from '@flexicms/core/flexi/types';
import { resolveLocaleContext } from '@flexicms/core/localization/resolve';
import type { StatusLocale } from '@flexicms/core/versions/status';
import { LOCALE_KEY, resolveAdminLocale } from '../localization';

/**
 * Resuelve el locale de contenido activo del Admin (cookie `LOCALE_KEY`, R8.1)
 * para evaluar `_status` en las vistas de drafts/versiones. Igual criterio que
 * el formulario: el badge del doc y el historial deben contar la misma historia.
 * Devuelve `null` sin `localization` (R1.3), donde `_status` es un string.
 */
export function adminStatusLocale(
	cookieValue: string | undefined,
	config: FlexiCmsConfig,
): StatusLocale | null {
	const activeLocale = resolveAdminLocale(cookieValue, config);
	if (!activeLocale) return null;
	return resolveLocaleContext(config, { locale: activeLocale });
}

export function statusFromCookie(cookies: { get(name: string): { value: string } | undefined }, config: FlexiCmsConfig): StatusLocale | null {
	return adminStatusLocale(cookies.get(LOCALE_KEY)?.value, config);
}
