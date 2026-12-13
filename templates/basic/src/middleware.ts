import { defineMiddleware } from 'astro/middleware';
import flexicmsConfig from '../flexicms.config';
import { getCollection, getDb } from '@flexicms/core/collections';
import { resolveRequestUser } from '@flexicms/core/auth/strategies';
import { jsonError } from '@flexicms/core/api/errors';

function isWebsiteInternalPath(pathname: string): boolean {
	return pathname === '/website' || pathname.startsWith('/website/');
}

function isWebsitePath(pathname: string): boolean {
	// Storefront-only: everything that is not /admin, /api, or /website-internal.
	if (pathname === '/admin' || pathname.startsWith('/admin/')) return false;
	if (pathname === '/api' || pathname.startsWith('/api/')) return false;
	if (isWebsiteInternalPath(pathname)) return false;
	return true;
}

function publicWebsitePath(pathname: string): string {
	if (pathname === '/website') return '/';
	return pathname.startsWith('/website/') ? pathname.slice('/website'.length) : pathname;
}

export const onRequest = defineMiddleware(async (context, next) => {
	const { pathname } = context.url;
	const websitePath = publicWebsitePath(pathname).replace(/\/+$/, '') || '/';
	const isAccountRoute =
		websitePath === '/account' ||
		websitePath === '/account/profile' ||
		websitePath === '/account/orders';
	const isStoreAuthPage =
		websitePath === '/auth/login' || websitePath === '/auth/register';
	// admin/preview: la página de borrador necesita la sesión para leer con
	// `draft: true` y `overrideAccess: false`.
	const isPreviewRoute = websitePath === '/preview' || websitePath.startsWith('/preview/');

	if (isAccountRoute || isStoreAuthPage || isPreviewRoute) {
		const userCollection = getCollection('users');
		if (userCollection?.auth) {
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
		}
	}

	if (isWebsitePath(pathname)) {
		return context.rewrite(`/website${pathname}${context.url.search}`);
	}

	if (isWebsiteInternalPath(pathname)) {
		return next();
	}

	return next();
});
