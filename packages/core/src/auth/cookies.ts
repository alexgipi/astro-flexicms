import type { CookieAuthConfig } from '../flexi/types';

export const AUTH_TOKEN_COOKIE = 'flexicms-token';

function parseCookies(cookieHeader: string | null): Map<string, string> {
	const out = new Map<string, string>();
	if (!cookieHeader) return out;
	for (const part of cookieHeader.split(';')) {
		const idx = part.indexOf('=');
		if (idx === -1) continue;
		const key = part.slice(0, idx).trim();
		const value = part.slice(idx + 1).trim();
		if (key) out.set(key, decodeURIComponent(value));
	}
	return out;
}

export function getTokenCookie(request: Request): string | undefined {
	return parseCookies(request.headers.get('cookie')).get(AUTH_TOKEN_COOKIE);
}

export interface BuildCookieOptions extends CookieAuthConfig {
	maxAge?: number;
	clear?: boolean;
}

function buildCookieValue(token: string, options: BuildCookieOptions): string {
	const parts = [`${AUTH_TOKEN_COOKIE}=${options.clear ? '' : encodeURIComponent(token)}`];
	parts.push('Path=/');
	parts.push('HttpOnly');
	const sameSite = options.sameSite ?? 'lax';
	parts.push(`SameSite=${sameSite.charAt(0).toUpperCase()}${sameSite.slice(1)}`);
	if (options.secure) parts.push('Secure');
	if (options.domain) parts.push(`Domain=${options.domain}`);
	if (options.clear) {
		parts.push('Max-Age=0');
		parts.push('Expires=Thu, 01 Jan 1970 00:00:00 GMT');
	} else if (options.maxAge !== undefined) {
		parts.push(`Max-Age=${Math.floor(options.maxAge)}`);
		const expires = new Date(Date.now() + options.maxAge * 1000);
		parts.push(`Expires=${expires.toUTCString()}`);
	}
	return parts.join('; ');
}

/** Añade la cabecera `Set-Cookie` con el token `flexicms-token` (C3). */
export function setTokenCookie(
	headers: Headers,
	token: string,
	options: BuildCookieOptions,
): void {
	headers.append('Set-Cookie', buildCookieValue(token, options));
}

/** Limpia la cookie `flexicms-token` en la respuesta (D2). */
export function clearTokenCookie(headers: Headers, options: BuildCookieOptions): void {
	headers.append('Set-Cookie', buildCookieValue('', { ...options, clear: true }));
}