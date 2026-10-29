import { defineMiddleware } from 'astro/middleware';
import { getAdminUserCollection, getCollection, getDb, setFlexicmsConfig } from '@flexicms/core/collections';
import { getFlexicms } from '@flexicms/core/local-api';
import { resolveRequestUser } from '@flexicms/core/auth/strategies';
import { buildAccessRequest, resolveAccess } from '@flexicms/core/access';
import { createHookContext } from '@flexicms/core/hooks/context';
import { forbiddenResponse, jsonError } from '@flexicms/core/api/errors';

function cfg() { return (globalThis as any).__flexicmsConfig; }

function applyCors(response: Response, request: Request): Response {
	const origin = request.headers.get('origin');
	const allowed = cfg()?.cors?.includes(origin ?? '');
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

function isApiPath(pathname: string): boolean {
	return pathname === '/api' || pathname.startsWith('/api/');
}

export const onRequest = defineMiddleware(async (context, next) => {
	if (!(globalThis as any).__flexicmsConfig?.collections) console.error("[mw] NO CONFIG - collections undefined");
	const config = cfg();
	if (config) { setFlexicmsConfig(config); getFlexicms({ config }); }
	const { pathname } = context.url;

	// Admin paths: resolve admin user
	if (isAdminPath(pathname)) {
		const adminCol = getAdminUserCollection(config);
		if (!adminCol) return next();

		const resolution = await resolveRequestUser(context.request, adminCol, config, getDb(config));
		context.locals.user = resolution.user;
		context.locals.strategy = resolution.strategy;
		context.locals.sid = resolution.sid ?? null;

		const PUBLIC_ADMIN_PATHS = new Set(['/admin/login', '/admin/forgot-password']);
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
					const url = new URL('/admin', context.url);
					const redirect = context.url.searchParams.get('redirect');
					if (redirect && redirect.startsWith('/')) url.pathname = redirect;
					return context.redirect(url.pathname + url.search);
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
		if (adminResolution !== true) return jsonError('Forbidden', 403);

		return next();
	}

	if (!isApiPath(pathname)) return next();

	const colSlug = pathname === '/api' ? null : pathname.split('/')[2] ?? null;
	if (colSlug === null) return next();

	const collection = colSlug ? getCollection(colSlug) : undefined;
	if (colSlug && !collection && colSlug !== 'admin') {
		return applyCors(jsonError(`Unknown collection: ${colSlug}`, 404), context.request);
	}

	if (context.request.method === 'OPTIONS') {
		return applyCors(new Response(null, { status: 204 }), context.request);
	}

	if (collection) {
		const resolution = await resolveRequestUser(context.request, collection, config, getDb(config));
		context.locals.user = resolution.user;
		context.locals.strategy = resolution.strategy;
		context.locals.sid = resolution.sid ?? null;
		if (resolution.blocked) return applyCors(jsonError(resolution.blocked.message, resolution.blocked.status), context.request);

		const accessReq = buildAccessRequest(collection, resolution.user, config, undefined, (globalThis as any).__flexicms);
		const access = await resolveAccess({ owner: collection, operation: 'read', req: accessReq });
		if (access !== true) return applyCors(forbiddenResponse(), context.request);
	}

	const response = await next();
	return applyCors(response, context.request);
});
