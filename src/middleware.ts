import { defineMiddleware } from 'astro/middleware';
import flexicmsConfig from '../flexicms.config';
import { getAdminUserCollection, getCollection, getDb, setFlexicmsConfig } from '@flexicms/core/collections';
import { resolveRequestUser } from '@flexicms/core/auth/strategies';
import { buildAccessRequest, resolveAccess } from '@flexicms/core/access';
import { createHookContext } from '@flexicms/core/hooks/context';
import { forbiddenResponse, jsonError } from '@flexicms/core/api/errors';

setFlexicmsConfig(flexicmsConfig);

function applyCors(response: Response, request: Request): Response {
	const origin = request.headers.get('origin');
	if (!origin) return response;

	const allowed = flexicmsConfig.cors && flexicmsConfig.cors.includes(origin);
	if (!allowed) return response;

	const headers = new Headers(response.headers);
	headers.set('Access-Control-Allow-Origin', origin);
	headers.set('Vary', 'Origin');

	if (
		request.headers.get('access-control-request-method') ||
		request.headers.get('access-control-request-headers')
	) {
		headers.set(
			'Access-Control-Allow-Methods',
			'DELETE, GET, HEAD, OPTIONS, PATCH, POST, PUT',
		);
		headers.set(
			'Access-Control-Allow-Headers',
			request.headers.get('access-control-request-headers') ?? 'Content-Type',
		);
	}

	headers.set('Access-Control-Allow-Credentials', 'true');

	return new Response(response.body, {
		status: response.status,
		statusText: response.statusText,
		headers,
	});
}

const PUBLIC_ADMIN_PATHS = new Set(['/admin/login', '/admin/forgot-password']);
const PUBLIC_ADMIN_PREFIXES = ['/admin/reset/', '/admin/verify/'];

function isAdminPath(pathname: string): boolean {
	return pathname === '/admin' || pathname.startsWith('/admin/');
}

function isPublicAdminPath(pathname: string): boolean {
	return (
		PUBLIC_ADMIN_PATHS.has(pathname) ||
		PUBLIC_ADMIN_PREFIXES.some((prefix) => pathname.startsWith(prefix))
	);
}

function isApiPath(pathname: string): boolean {
	return pathname === '/api' || pathname.startsWith('/api/');
}

function isWebsiteInternalPath(pathname: string): boolean {
	return pathname === '/website' || pathname.startsWith('/website/');
}

function isWebsitePath(pathname: string): boolean {
	return (
		!isAdminPath(pathname) &&
		!isApiPath(pathname) &&
		!isWebsiteInternalPath(pathname)
	);
}

function publicWebsitePath(pathname: string): string {
	if (pathname === '/website') return '/';
	return pathname.startsWith('/website/') ? pathname.slice('/website'.length) : pathname;
}

function safeWebsiteRedirect(target: string | null, fallback = '/account/profile'): string {
	if (!target || !target.startsWith('/')) return fallback;
	try {
		const destination = new URL(target, 'https://flexicms.local');
		if (destination.origin !== 'https://flexicms.local') return fallback;
		return `${destination.pathname}${destination.search}${destination.hash}`;
	} catch {
		return fallback;
	}
}

/** Solo permite destinos locales; evita open redirects (R3.4). */
function safeAdminRedirect(target: string | null): string {
	if (
		!target ||
		!target.startsWith('/') ||
		target.startsWith('//') ||
		target.startsWith('/\\')
	) {
		return '/admin';
	}

	return target;
}

/**
 * Resuelve `locals.user`/`locals.strategy` para rutas de colecciones con auth
 * (cookie, JWT, API key o estrategias custom). Actúa en `/api/*` y `/admin/*`.
 */
export const onRequest = defineMiddleware(async (context, next) => {
	const { pathname } = context.url;
	const websitePath = publicWebsitePath(pathname).replace(/\/+$/, '') || '/';
	const isAccountRoute =
		websitePath === '/account' ||
		websitePath === '/account/profile' ||
		websitePath === '/account/orders';
	const isStoreAuthPage =
		websitePath === '/auth/login' || websitePath === '/auth/register';

	// Las páginas de cuenta/autenticación del storefront usan la colección de
	// usuarios; la página protegida usa la misma identidad que el Admin. Esto
	// también se ejecuta tras el rewrite interno a `/website/*` para SSR.
	if (isAccountRoute || isStoreAuthPage) {
		const userCollection = getCollection('users');
		if (!userCollection?.auth) {
			return new Response('La autenticación de usuarios no está configurada.', {
				status: 503,
			});
		}

		const resolution = await resolveRequestUser(
			context.request,
			userCollection,
			flexicmsConfig,
			getDb(flexicmsConfig),
		);
		context.locals.user = resolution.user;
		context.locals.strategy = resolution.strategy;
		context.locals.sid = resolution.sid ?? null;

		if (resolution.blocked) {
			return jsonError(resolution.blocked.message, resolution.blocked.status);
		}

		if (isAccountRoute && !resolution.user) {
			const loginUrl = new URL('/auth/login', context.url);
			const returnTo = websitePath === '/account'
				? '/account/profile'
				: `${websitePath}${context.url.search}`;
			loginUrl.searchParams.set('redirect', returnTo);
			return context.redirect(loginUrl.pathname + loginUrl.search);
		}

		if (isStoreAuthPage && resolution.user) {
			return context.redirect(
				safeWebsiteRedirect(context.url.searchParams.get('redirect')),
			);
		}
	}

	// Las rutas públicas del sitio se resuelven internamente
	// contra src/pages/website/* sin exponer /website en la URL.
	if (isWebsitePath(pathname)) {
		return context.rewrite(`/website${pathname}${context.url.search}`);
	}

	// El namespace /website es interno y solo se alcanza mediante rewrite().
	if (isWebsiteInternalPath(pathname)) {
		return next();
	}

	if (isAdminPath(pathname)) {
		const adminCol = getAdminUserCollection(flexicmsConfig);
		if (!adminCol) return next();

		const resolution = await resolveRequestUser(
			context.request,
			adminCol,
			flexicmsConfig,
			getDb(flexicmsConfig),
		);

		context.locals.user = resolution.user;
		context.locals.strategy = resolution.strategy;
		context.locals.sid = resolution.sid ?? null;

		if (isPublicAdminPath(pathname)) {
			if (pathname === '/admin/login' && resolution.user) {
				const adminAccess = await resolveAccess({
					owner: adminCol,
					operation: 'admin',
					req: buildAccessRequest(
						adminCol,
						resolution.user,
						flexicmsConfig,
					),
				});
				if (adminAccess === true) {
					return context.redirect(
						safeAdminRedirect(context.url.searchParams.get('redirect')),
					);
				}
			}

			return next();
		}

		if (!resolution.user) {
			const loginUrl = new URL('/admin/login', context.url);
			loginUrl.searchParams.set(
				'redirect',
				`${pathname}${context.url.search}`,
			);

			return context.redirect(loginUrl.pathname + loginUrl.search);
		}

		const accessReq = buildAccessRequest(
			adminCol,
			context.locals.user,
			flexicmsConfig,
			createHookContext(),
		);

		const adminResolution = await resolveAccess({
			owner: adminCol,
			operation: 'admin',
			req: accessReq,
		});

		if (adminResolution !== true) return forbiddenResponse();

		return next();
	}

	if (!isApiPath(pathname)) return next();

	const segments = pathname.split('/').filter(Boolean);
	const colSlug = segments[1];

	if (context.request.method === 'OPTIONS') {
		const response = new Response(null, { status: 204 });
		return applyCors(response, context.request);
	}

	const collection = colSlug ? getCollection(colSlug) : undefined;

	// G4: en `/api/*` las colecciones públicas (sin auth) y los globals
	// resuelven `locals.user` contra la colección admin, para que el
	// access/RBAC disponga del usuario. Sin token es una comprobación barata.
	const resolutionCollection = collection?.auth
		? collection
		: getAdminUserCollection(flexicmsConfig);

	let response: Response;

	if (resolutionCollection) {
		const resolution = await resolveRequestUser(
			context.request,
			resolutionCollection,
			flexicmsConfig,
			getDb(flexicmsConfig),
		);

		if (resolution.blocked) {
			return jsonError(
				resolution.blocked.message,
				resolution.blocked.status,
			);
		}

		context.locals.user = resolution.user;
		context.locals.strategy = resolution.strategy;
		context.locals.sid = resolution.sid ?? null;

		response = await next();

		if (resolution.responseHeaders) {
			const headers = new Headers(response.headers);

			resolution.responseHeaders.forEach((value, key) => {
				headers.append(key, value);
			});

			response = new Response(response.body, {
				status: response.status,
				statusText: response.statusText,
				headers,
			});
		}
	} else {
		response = await next();
	}

	return applyCors(response, context.request);
});
