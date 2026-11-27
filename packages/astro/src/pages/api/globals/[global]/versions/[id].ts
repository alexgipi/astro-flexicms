import flexicmsConfig from '@flexicms/config';
import type { APIRoute } from 'astro';
import { getGlobal } from '@flexicms/core/collections';
import { getFlexicms } from '@flexicms/core/local-api';
import { handleLocalError } from '@flexicms/core/local-api/errors';
import { jsonError } from '@flexicms/core/api/errors';
import { createHookContext } from '@flexicms/core/hooks/context';
import { localeParamsFromSearchParams } from '@flexicms/core/localization/rest';

export const prerender = false;

export const GET: APIRoute = async ({ params, url, request, locals }) => {
	const slug = params.global ?? '';
	const id = params.id ?? '';
	const global = getGlobal(slug);
	if (!global) return jsonError(`Unknown global: ${slug}`, 404);
	if (!id) return jsonError('Missing parameters', 400);
	const depthRaw = url.searchParams.get('depth');
	const depth = depthRaw === null ? flexicmsConfig.defaultDepth ?? 2 : Number(depthRaw);
	if (!Number.isSafeInteger(depth) || depth < 0) return jsonError('depth debe ser un entero >= 0', 400);
	const context = createHookContext();
	try {
		const version = await getFlexicms().findGlobalVersionByID({
			slug,
			id,
			depth,
			overrideAccess: false,
			user: locals.user,
			req: request,
			context,
			...localeParamsFromSearchParams(url.searchParams),
		});
		return new Response(JSON.stringify(version), { status: 200, headers: { 'Content-Type': 'application/json' } });
	} catch (error) {
		return handleLocalError({ error, config: flexicmsConfig, global, user: locals.user, context, flexicms: getFlexicms() });
	}
};

export const POST: APIRoute = async ({ params, request, url, locals }) => {
	const slug = params.global ?? '';
	const id = params.id ?? '';
	const global = getGlobal(slug);
	if (!global) return jsonError(`Unknown global: ${slug}`, 404);
	if (!id) return jsonError('Missing parameters', 400);
	const context = createHookContext();
	try {
		const doc = await getFlexicms().restoreGlobalVersion({
			slug,
			id,
			overrideAccess: false,
			user: locals.user,
			req: request,
			context,
			...localeParamsFromSearchParams(url.searchParams),
		});
		return new Response(JSON.stringify({ message: 'Version restored successfully.', doc }), {
			status: 200,
			headers: { 'Content-Type': 'application/json' },
		});
	} catch (error) {
		return handleLocalError({ error, config: flexicmsConfig, global, user: locals.user, context, flexicms: getFlexicms() });
	}
};
