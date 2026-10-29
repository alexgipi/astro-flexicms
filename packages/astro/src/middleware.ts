import { defineMiddleware } from 'astro/middleware';
import { getAdminUserCollection, getCollection, getDb, setFlexicmsConfig } from '@flexicms/core/collections';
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
	console.log("[mw] path=", context.url.pathname, "adminCol=", !!getAdminUserCollection(cfg()), "user=", !!context.locals.user);
	const config = cfg();
	if (config) setFlexicmsConfig(config);
	const { pathname } = context.url;

	// Admin paths: resolve admin user
	if (isAdminPath(pathname)) {
		const adminCol = getAdminUserCollection(config);
		if (adminCol) {
			const resolution = await resolveRequestUser(context.request, adminCol, config, getDb(config));
			context.locals.user = resolution.user;
			context.locals.strategy = resolution.strategy;
			context.locals.sid = resolution.sid ?? null;
			if (resolution.blocked) return jsonError(resolution.blocked.message, resolution.blocked.status);
		}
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
