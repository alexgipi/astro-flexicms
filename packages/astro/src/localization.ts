import type { ConfiguredLabel, FlexiCmsConfig } from '@flexicms/core/flexi/types';
import { LOCALE_KEY } from '@flexicms/core/preferences';
import {
	availableAdminLocales,
	configLocales,
} from '@flexicms/core/localization/resolve';

export { LOCALE_KEY };

/** Locale serializable para el selector del Admin (R8.1): label sin resolver + rtl. */
export interface AdminLocaleOption {
	code: string;
	label?: ConfiguredLabel;
	rtl?: boolean;
}

/**
 * Estado por petición que inicializa cada isla hidratada del Admin (R8).
 * `activeLocale` viene de la cookie `LOCALE_KEY` (independiente del idioma de
 * interfaz, R1.1) y `locales` ya pasó por `filterAvailableLocales` en servidor
 * (R4: no se recalcula en cada navegación).
 */
export interface AdminLocaleClientConfig {
	activeLocale: string;
	defaultLocale: string;
	locales: AdminLocaleOption[];
	instanceId: string;
}

/**
 * Resuelve el locale de contenido activo del Admin desde su cookie; el
 * `defaultLocale` cuando falta o es un código no configurado (R2).
 */
export function resolveAdminLocale(cookieValue: unknown, config: FlexiCmsConfig): string {
	const localization = config.localization;
	if (!localization) return '';
	if (typeof cookieValue === 'string') {
		const known = new Set(configLocales(config).map((locale) => locale.code));
		if (known.has(cookieValue)) return cookieValue;
	}
	return localization.defaultLocale;
}

/**
 * Config de locale serializable para las islas del Admin; `null` cuando no hay
 * `localization` en la config (R1.3: el selector no se renderiza).
 */
export async function getAdminLocaleClientConfig(
	cookieValue: unknown,
	config: FlexiCmsConfig,
	locals: object,
	req?: unknown,
): Promise<AdminLocaleClientConfig | null> {
	if (!config.localization) return null;
	const locales = await availableAdminLocales(config, req);
	const requestLocals = locals as { __flexicmsAdminLocaleInstanceId?: string };
	requestLocals.__flexicmsAdminLocaleInstanceId ??= globalThis.crypto.randomUUID();
	return {
		activeLocale: resolveAdminLocale(cookieValue, config),
		defaultLocale: config.localization.defaultLocale,
		locales: locales.map((locale) => ({
			code: locale.code,
			...(locale.label !== undefined ? { label: locale.label } : {}),
			...(locale.rtl === true ? { rtl: true } : {}),
		})),
		instanceId: requestLocals.__flexicmsAdminLocaleInstanceId,
	};
}
