import type { FlexiCmsConfig, LocaleConfig, LocaleInput } from '../flexi/types';
import { APIError } from '../local-api/errors';

/**
 * Resolvers compartidos de localización de contenido (localization/spec F1).
 * Un único punto para Local API, REST y Admin: el locale solicitado, la cadena
 * de fallback (R3.2) y los tokens `'all'`/`'*'` se resuelven aquí una sola vez
 * por petición y se reutilizan en lectura y escritura (decisión de plan.md).
 */

/** Tokens aceptados como `locale` para pedir todos los locales (R7.3). */
const ALL_LOCALE_TOKENS = new Set(['all', '*']);

/** Tokens que deshabilitan el fallback en `fallbackLocale` (R7.1/R7.2). */
const FALLBACK_DISABLED_TOKENS = new Set(['null', 'false', 'none']);

export function isAllLocalesToken(value: unknown): value is string {
	return typeof value === 'string' && ALL_LOCALE_TOKENS.has(value);
}

/** `fallbackLocale` explícito que deshabilita el relleno de fallback. */
export function isFallbackDisabledToken(value: unknown): boolean {
	return typeof value === 'string' && FALLBACK_DISABLED_TOKENS.has(value);
}

/** Locales normalizados: los strings se tratan como `{ code }` (R3.1). */
export function normalizeLocales(locales: readonly LocaleInput[]): LocaleConfig[] {
	return locales.map((entry) => (typeof entry === 'string' ? { code: entry } : entry));
}

/** Locales normalizados de la config; vacío si no hay `localization`. */
export function configLocales(config: FlexiCmsConfig): LocaleConfig[] {
	return config.localization ? normalizeLocales(config.localization.locales) : [];
}

/** Códigos de locale válidos de la config. */
export function localeCodes(config: FlexiCmsConfig): Set<string> {
	return new Set(configLocales(config).map((locale) => locale.code));
}

/**
 * Locales visibles en el selector del Admin (R4): `filterAvailableLocales`
 * evaluado en servidor con el `req` de la petición. Los códigos ajenos a la
 * config se ignoran (R4.3) y un error/resultado vacío deja el selector con
 * todos los `locales`.
 */
export async function availableAdminLocales(
	config: FlexiCmsConfig,
	req?: unknown,
): Promise<LocaleConfig[]> {
	const locales = configLocales(config);
	const filter = config.localization?.filterAvailableLocales;
	if (!filter) return locales;
	try {
		const filtered = await filter({
			req: req as Parameters<NonNullable<typeof filter>>[0]['req'],
			locales,
		});
		if (!Array.isArray(filtered) || filtered.length === 0) return locales;
		const valid = new Set(locales.map((locale) => locale.code));
		const out = filtered.filter(
			(locale) => typeof locale === 'object' && locale !== null && valid.has(locale.code),
		);
		return out.length > 0 ? out : locales;
	} catch {
		return locales;
	}
}

/**
 * Resolución de locale de una operación (R3.2). `returnAllLocales` corresponde
 * a `locale: 'all'`/`'*'` (R7.3); `fallbackChain` se recorre en orden y no
 * repite locales (los ciclos declarados se cortan de forma natural).
 */
export interface LocaleResolution {
	/** Locale efectivo de la operación; el `defaultLocale` si no se pidió uno. */
	activeLocale: string;
	/** Locales a los que recurrir cuando falta valor, en orden (R3.2). */
	fallbackChain: readonly string[];
	/** `locale: 'all'`/`'*'`: devolver los objetos por locale completos. */
	returnAllLocales: boolean;
	/** Códigos de locale configurados; detecta valores con shape de mapa por locale. */
	codes: ReadonlySet<string>;
}

function invalidLocaleError(value: unknown): APIError {
	return new APIError(`locale inválido: '${String(value)}' no es un locale configurado (ni 'all'/'*')`, 400);
}

function invalidFallbackError(value: unknown): APIError {
	return new APIError(
		`fallbackLocale inválido: '${String(value)}' no es un locale configurado (ni 'null'/'false'/'none')`,
		400,
	);
}

/**
 * Resuelve el contexto de locale de una petición/operación.
 *
 * - Sin `localization` en la config y sin locale pedido → `null` (camino actual,
 *   cero coste; R1.3).
 * - Sin `localization` y con `locale`/`fallbackLocale` → `APIError` 400 (R7.4:
 *   nunca se ignora en silencio).
 */
export function resolveLocaleContext(
	config: FlexiCmsConfig,
	requested: { locale?: unknown; fallbackLocale?: unknown },
): LocaleResolution | null {
	const localization = config.localization;
	if (!localization) {
		if (requested.locale === undefined && requested.fallbackLocale === undefined) return null;
		throw new APIError(
			`'locale'/'fallbackLocale' requieren 'localization' en la config (specs/configuration/localization)`,
			400,
		);
	}

	const locales = normalizeLocales(localization.locales);
	const byCode = new Map(locales.map((locale) => [locale.code, locale]));
	const defaultLocale = localization.defaultLocale;

	let activeLocale = defaultLocale;
	let returnAllLocales = false;
	if (requested.locale !== undefined) {
		if (isAllLocalesToken(requested.locale)) {
			returnAllLocales = true;
		} else if (typeof requested.locale !== 'string' || !byCode.has(requested.locale)) {
			throw invalidLocaleError(requested.locale);
		} else {
			activeLocale = requested.locale;
		}
	}

	// Fallback explícito de la petición (R7.1): locale, array, `false` o los
	// tokens 'null'/'false'/'none'. `undefined` = cadena declarada del locale.
	let explicitFallbacks: string[] | undefined;
	let fallbackDisabled = false;
	const rawFallback = requested.fallbackLocale;
	if (rawFallback !== undefined && rawFallback !== null) {
		if (rawFallback === false || isFallbackDisabledToken(rawFallback)) {
			fallbackDisabled = true;
		} else if (typeof rawFallback === 'string') {
			if (!byCode.has(rawFallback)) throw invalidFallbackError(rawFallback);
			explicitFallbacks = [rawFallback];
		} else if (Array.isArray(rawFallback)) {
			explicitFallbacks = [];
			for (const item of rawFallback) {
				if (typeof item !== 'string' || !byCode.has(item)) throw invalidFallbackError(item);
				explicitFallbacks.push(item);
			}
		} else {
			throw invalidFallbackError(rawFallback);
		}
	} else if (rawFallback === null) {
		// `null` explícito equivale al token 'null' (parity de formas REST/Local).
		fallbackDisabled = true;
	}

	// R3.2: explícito → fallbackLocale del locale activo (en orden) →
	// defaultLocale. Con `fallback: false` solo se aplica el explícito (R2).
	const chain: string[] = [];
	const seen = new Set<string>([activeLocale]);
	const push = (code: string): void => {
		if (seen.has(code)) return;
		seen.add(code);
		chain.push(code);
	};
	for (const code of explicitFallbacks ?? []) push(code);
	if (!fallbackDisabled && localization.fallback !== false) {
		const own = byCode.get(activeLocale)?.fallbackLocale;
		for (const code of Array.isArray(own) ? own : own !== undefined ? [own] : []) push(code);
		push(defaultLocale);
	}

	return { activeLocale, fallbackChain: chain, returnAllLocales, codes: new Set(byCode.keys()) };
}

/**
 * Resolución de valor por locale con la cadena de fallback (R3.2/R7.1): primer
 * locale de la cadena con valor presente; `undefined` si ninguno lo tiene.
 *
 * Asume que el valor es un objeto por locale o un valor plano (la detección de
 * si un objeto es un mapa por locale la hace `fields.ts`, que conoce los
 * códigos de la config). `null` cuenta como ausente: el fallback rellena, y
 * sin cadena devuelve `null` (R3.2 "no tiene valor").
 */
export function resolveLocalizedValue(
	value: unknown,
	resolution: LocaleResolution | null,
): unknown {
	if (!resolution || resolution.returnAllLocales) return value;
	if (!isPlainObject(value)) return value;
	const direct = value[resolution.activeLocale];
	if (direct !== undefined && direct !== null) return direct;
	for (const code of resolution.fallbackChain) {
		const candidate = value[code];
		if (candidate !== undefined && candidate !== null) return candidate;
	}
	return direct === null ? null : undefined;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}
