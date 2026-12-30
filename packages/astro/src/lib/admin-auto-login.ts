import type { Collection, FlexiCmsConfig } from '@flexicms/core/flexi/types';
import type { FlexiCms } from '@flexicms/core/flexi';
import { getAdminAutoLoginConfig } from '@flexicms/core/auth/admin-auto';
import { setTokenCookie } from '@flexicms/core/auth/cookies';
import { normalizeAuth } from '@flexicms/core/auth/fields';
import { getFlexicms } from '@flexicms/core/local-api';

const AUTO_LOGIN_EXCLUDED_PATHS = new Set([
	'/admin/logout',
	'/admin/forgot-password',
	'/admin/create-first-user',
	'/admin/unauthorized',
]);

const AUTO_LOGIN_EXCLUDED_PREFIXES = ['/admin/reset/', '/admin/verify/'];

/** Rutas del Admin donde `autoLogin` no debe iniciar sesión automáticamente. */
export function isAdminAutoLoginPath(pathname: string): boolean {
	if (AUTO_LOGIN_EXCLUDED_PATHS.has(pathname)) return false;
	if (AUTO_LOGIN_EXCLUDED_PREFIXES.some((prefix) => pathname.startsWith(prefix))) return false;
	return true;
}

/** Sanea un `redirect` local del Admin: evita open redirects y bucles hacia el login. */
export function sanitizeAdminRedirect(
	value: string | null | undefined,
	fallback = '/admin',
): string {
	if (!value || !value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) {
		return fallback;
	}
	const pathname = value.split(/[?#]/, 1)[0];
	if (pathname === '/admin/login') return fallback;
	return value;
}

/** Destino al que redirige el auto-login tras autenticar (respeta `?redirect=` en `/admin/login`). */
export function resolveAdminAutoLoginTarget(
	pathname: string,
	search: string,
	searchParams: URLSearchParams,
): string {
	if (pathname === '/admin/login') {
		return sanitizeAdminRedirect(searchParams.get('redirect'), '/admin');
	}
	return `${pathname}${search}`;
}

export interface AttemptAdminAutoLoginArgs {
	config: FlexiCmsConfig;
	collection: Collection;
	request: Request;
	target: string;
	flexicms?: FlexiCms;
}

/**
 * Modo completo de `admin.autoLogin` (I4): autentica en servidor con las
 * credenciales configuradas, setea la cookie `flexicms-token` y devuelve un 302
 * al destino solicitado. Devuelve `null` si no aplica o las credenciales fallan
 * (el middleware sigue el flujo normal hacia el login, sin bucles).
 */
export async function attemptAdminAutoLogin(
	args: AttemptAdminAutoLoginArgs,
): Promise<Response | null> {
	const options = getAdminAutoLoginConfig(args.config);
	if (!options || options.prefillOnly === true) return null;

	let targetUrl: URL;
	try {
		targetUrl = new URL(args.target, args.request.url);
	} catch {
		return null;
	}
	if (!isAdminAutoLoginPath(targetUrl.pathname) || targetUrl.pathname === '/admin/login') {
		return null;
	}

	const flexicms = args.flexicms ?? getFlexicms();
	const auth = normalizeAuth(args.collection.auth);

	let result;
	try {
		result = await flexicms.login({
			collection: args.collection.slug,
			email: options.email,
			username: options.username,
			password: options.password ?? '',
			req: args.request,
		});
	} catch {
		return null;
	}

	const headers = new Headers();
	headers.set('Location', args.target);
	headers.set('Cache-Control', 'no-store');
	setTokenCookie(headers, result.token, {
		maxAge: auth.tokenExpiration,
		...auth.cookies,
	});
	return new Response(null, { status: 302, headers });
}
