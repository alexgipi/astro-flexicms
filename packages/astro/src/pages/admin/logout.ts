import type { APIRoute } from 'astro';
import { getAdminUserCollection } from '@flexicms/core/collections';
import { logoutOperation } from '@flexicms/core/auth/operations';

export const prerender = false;

export const GET: APIRoute = async (context) => {
	const flexicmsConfig = (globalThis as any).__flexicmsConfig;
	const collection = getAdminUserCollection(flexicmsConfig);

	if (!collection?.auth) {
		return context.redirect('/admin/login', 303);
	}

	const response = await logoutOperation(context, collection);
	const headers = new Headers(response.headers);
	headers.set('Location', new URL('/admin/login', context.url).toString());

	return new Response(null, { status: 303, headers });
};
