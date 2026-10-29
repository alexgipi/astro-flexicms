import { defineMiddleware } from 'astro/middleware';
import flexicmsConfig from '../flexicms.config';
import { getCollection, getDb } from '@flexicms/core/collections';
import { resolveRequestUser } from '@flexicms/core/auth/strategies';
import { buildAccessRequest, resolveAccess } from '@flexicms/core/access';
import { createHookContext } from '@flexicms/core/hooks/context';
import { forbiddenResponse, jsonError } from '@flexicms/core/api/errors';

function applyCors(response: Response, request: Request): Response {
	const origin = request.headers.get('origin');
	const allowed = flexicmsConfig.cors && flexicmsConfig.cors.includes(origin ?? '');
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

const PUBLIC_ADMIN_PATHS = new Set(['/admin/login', '/admin/forgot-password']);
const PUBLIC_ADMIN_PREFIXES = ['/admin/reset/', '/admin/verify/'];

function isAdminPath(pathname: string): boolean {
	return pathname === '/admin' || pathname.startsWith('/admin/');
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

// Storefront-only middleware. API/admin handling lives in @flexicms/astro.
export const onRequest = defineMiddleware(async (context, next) => {
	const { pathname } = context.url;

	// Las páginas de cuenta/autenticación del storefront usan la colección de
	// usuarios; se resuelven en las rutas correspondientes.

	// Las páginas públicas del sitio se resuelven internamente
	// contra src/pages/website/* sin exponer /website en la URL.
	if (isWebsitePath(pathname)) {
		return context.rewrite(`/website${pathname}${context.url.search}`);
	}

	// El namespace /website es interno y solo se alcanza mediante rewrite().
	if (isWebsiteInternalPath(pathname)) {
		return next();
	}

	return next();
});
