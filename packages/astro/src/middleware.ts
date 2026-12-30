import { defineMiddleware } from 'astro/middleware';
import { getAdminUserCollection, getCollection, getDb } from '@flexicms/core/collections';
import { resolveRequestUser } from '@flexicms/core/auth/strategies';
import { getAdminAutoLoginConfig, warnAdminAutoLoginInProduction } from '@flexicms/core/auth/admin-auto';
import { buildAccessRequest, resolveAccess } from '@flexicms/core/access';
import { createHookContext } from '@flexicms/core/hooks/context';
import { forbiddenResponse, jsonError } from '@flexicms/core/api/errors';
import { matchCustomPath } from '@flexicms/core/api/custom-endpoints';
import type { FlexiCmsConfig } from '@flexicms/core/flexi/types';
import { getRuntimeFlexicmsConfig } from './runtime-config';
import { isHiddenAdminResourcePath } from './lib/admin-navigation';
import { compressResponse } from './lib/http-compression';
import {
	attemptAdminAutoLogin,
	isAdminAutoLoginPath,
	resolveAdminAutoLoginTarget,
	sanitizeAdminRedirect,
} from './lib/admin-auto-login';

function applyCors(response: Response, request: Request, config: FlexiCmsConfig): Response {
	const origin = request.headers.get('origin');
	const allowed = config?.cors?.includes(origin ?? '');
	if (!allowed) return response;
	const headers = new Headers(response.headers);
	headers.set('Access-Control-Allow-Origin', origin!);
	headers.set('Vary', 'Origin');
	if (request.headers.get('access-control-request-method') || request.headers.get('access-control-request-headers')) {
		headers.set('Access-Control-Allow-Methods', 'DELETE, GET, HEAD, OPTIONS, PATCH, POST, PUT');
		headers.set('Access-Control-Allow-Headers', request.headers.get('access-control-request-headers') ?? 'Content-Type');
	}
	headers.set('Access-Control-Allow-Credentials', 'true');
	return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

function isAdminPath(pathname: string): boolean {
	return pathname === '/admin' || pathname.startsWith('/admin/');
}

function isCollectionListPath(pathname: string): boolean {
	const segments = pathname.split('/').filter(Boolean);
	return segments.length === 3 && segments[0] === 'admin' && segments[1] === 'c';
}

function isApiPath(pathname: string): boolean {
	return pathname === '/api' || pathname.startsWith('/api/');
}

/**
 * Prefijos propios del framework bajo `/api`: no son colecciones, pero tienen
 * rutas inyectadas (`/api/globals/*`, `/api/flexicms/health`, `/api/access`,
 * `/api/flexicms-jobs/*`). Tratarlos como slug de colección los-devuelve un
 * 404 `Unknown collection` antes de que lleguen a su handler.
 */
export const RESERVED_API_PREFIXES = new Set(['access', 'admin', 'ai', 'flexicms', 'flexicms-assets', 'flexicms-jobs', 'globals']);

export const onRequest = defineMiddleware(async (context, next) => {
	const response = (await handleRequest(context, next)) as Response;
	return compressResponse(context.request, response);
});

const handleRequest = defineMiddleware(async (context, next) => {
	const { pathname } = context.url;

	// Assets estáticos self-hosted (Monaco min/vs): públicos y numerosos, no
	// deben resolver sesión ni pasar por CORS de la API (la compresión sí los
	// envuelve porque `onRequest` comprime la respuesta de este handler).
	if (isApiPath(pathname) && pathname.split('/')[2] === 'flexicms-assets') return next();

	const config = getRuntimeFlexicmsConfig();

	// Admin paths: resolve admin user
	if (isAdminPath(pathname)) {
		const adminCol = getAdminUserCollection(config);
		if (!adminCol) {
			if (
				isHiddenAdminResourcePath(config, pathname, context.locals.user ?? null, context.locals) &&
				!isCollectionListPath(pathname)
			) {
				return new Response('Not Found', { status: 404, statusText: 'Not Found' });
			}
			return next();
		}

		const resolution = await resolveRequestUser(context.request, adminCol, config, getDb(config));
		context.locals.user = resolution.user;
		context.locals.strategy = resolution.strategy;
		context.locals.sid = resolution.sid ?? null;
		context.locals.exp = resolution.exp ?? null;

		if (
			isHiddenAdminResourcePath(config, pathname, context.locals.user ?? null, context.locals) &&
			!isCollectionListPath(pathname)
		) {
			return new Response('Not Found', { status: 404, statusText: 'Not Found' });
		}

		// spec authentication I4/I6: auto-login completo (no `prefillOnly`) en
		// middleware; si falla, se sigue el flujo normal hacia el login.
		warnAdminAutoLoginInProduction(config);
		if (!resolution.user && getAdminAutoLoginConfig(config) && isAdminAutoLoginPath(pathname)) {
			const autoLoginResponse = await attemptAdminAutoLogin({
				config,
				collection: adminCol,
				request: context.request,
				target: resolveAdminAutoLoginTarget(pathname, context.url.search, context.url.searchParams),
			});
			if (autoLoginResponse) return autoLoginResponse;
		}

		// `/admin/create-first-user` es público mientras la colección de auth del
		// Admin está vacía (first-user-setup R2.2); la propia página cierra el
		// bootstrap cuando ya existe un usuario.
		const PUBLIC_ADMIN_PATHS = new Set(['/admin/login', '/admin/logout', '/admin/forgot-password', '/admin/create-first-user', '/admin/unauthorized']);
		const PUBLIC_ADMIN_PREFIXES = ['/admin/reset/', '/admin/verify/'];
		const isPublic = PUBLIC_ADMIN_PATHS.has(pathname) || PUBLIC_ADMIN_PREFIXES.some((p) => pathname.startsWith(p));

		if (isPublic) {
			if (pathname === '/admin/login' && resolution.user) {
				const adminAccess = await resolveAccess({
					owner: adminCol,
					operation: 'admin',
					req: buildAccessRequest(adminCol, resolution.user, config),
				});
				if (adminAccess === true) {
					const target = sanitizeAdminRedirect(
						context.url.searchParams.get('redirect'),
						'/admin',
					);
					return context.redirect(target);
				}
			}
			return next();
		}

		if (!resolution.user) {
			const loginUrl = new URL('/admin/login', context.url);
			loginUrl.searchParams.set('redirect', `${pathname}${context.url.search}`);
			return context.redirect(loginUrl.pathname + loginUrl.search);
		}

		const accessReq = buildAccessRequest(adminCol, context.locals.user, config, createHookContext());
		const adminResolution = await resolveAccess({ owner: adminCol, operation: 'admin', req: accessReq });
		if (adminResolution !== true) return context.redirect('/admin/unauthorized', 302);

		return next();
	}

	if (!isApiPath(pathname)) return next();

	const colSlug = pathname === '/api' ? null : pathname.split('/')[2] ?? null;
	if (colSlug === null) return next();

	const collection = colSlug ? getCollection(colSlug, config) : undefined;
	const isConfigCustomEndpoint =
		Boolean(colSlug) &&
		!collection &&
		Boolean(
			matchCustomPath(
				config.endpoints,
				context.request.method.toLowerCase(),
				pathname.split('/').filter(Boolean).slice(1),
			),
		);
	if (colSlug && !collection && !RESERVED_API_PREFIXES.has(colSlug) && !isConfigCustomEndpoint) {
		return applyCors(jsonError(`Unknown collection: ${colSlug}`, 404), context.request, config);
	}

	if (context.request.method === 'OPTIONS') {
		return applyCors(new Response(null, { status: 204 }), context.request, config);
	}

	const adminCol = getAdminUserCollection(config);
	const resolutionCollection = collection?.auth ? collection : (collection ? adminCol : adminCol);
	if (resolutionCollection) {
		const resolution = await resolveRequestUser(context.request, resolutionCollection, config, getDb(config));
		context.locals.user = resolution.user;
		context.locals.strategy = resolution.strategy;
		context.locals.sid = resolution.sid ?? null;
		context.locals.exp = resolution.exp ?? null;
		if (resolution.blocked) return applyCors(jsonError(resolution.blocked.message, resolution.blocked.status), context.request, config);
	}

	const response = await next();
	return applyCors(response, context.request, config);
});
