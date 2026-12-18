import {
	ADMIN_THEME_KEY,
	normalizeAdminThemePreference,
	type AdminThemePreference,
} from '@flexicms/core/preferences';

export type AdminTheme = 'light' | 'dark';

export interface ResolvedAdminTheme {
	/** Preferencia guardada en cookie: automatic, light o dark. */
	preference: AdminThemePreference;
	/** Tema efectivo aplicado en `html[data-theme]`. */
	theme: AdminTheme;
}

/**
 * Paridad con Payload: la cookie explícita manda; si es `automatic` (o no
 * existe) se usa la preferencia del sistema enviada por el navegador en
 * `Sec-CH-Prefers-Color-Scheme`. Sin hint, el SSR parte de `light` y el
 * bootstrap inline corrige con `prefers-color-scheme` antes de pintar.
 */
export function resolveAdminTheme(options: {
	cookie?: string | null;
	prefersColorScheme?: string | null;
}): ResolvedAdminTheme {
	const preference = normalizeAdminThemePreference(options.cookie);
	if (preference === 'light' || preference === 'dark') {
		return { preference, theme: preference };
	}
	const header = options.prefersColorScheme?.toLowerCase();
	const theme: AdminTheme = header === 'dark' ? 'dark' : 'light';
	return { preference, theme };
}

export function resolveAdminThemeFromRequest(
	cookies: { get(name: string): { value: string } | undefined },
	headers: Headers,
): ResolvedAdminTheme {
	return resolveAdminTheme({
		cookie: cookies.get(ADMIN_THEME_KEY)?.value,
		prefersColorScheme: headers.get('sec-ch-prefers-color-scheme'),
	});
}
