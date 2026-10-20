import flexicmsConfig from '../../../../../../flexicms.config';
import type { APIRoute } from 'astro';
import { getGlobal } from '../../../../../lib/collections';
import { getFlexicms } from '../../../../../lib/local-api';
import { handleLocalError } from '../../../../../lib/local-api/errors';
import { jsonError } from '../../../../../lib/api/errors';
import { createHookContext } from '../../../../../lib/hooks/context';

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
		});
		return new Response(JSON.stringify(version), { status: 200, headers: { 'Content-Type': 'application/json' } });
	} catch (error) {
		return handleLocalError({ error, config: flexicmsConfig, global, user: locals.user, context, flexicms: getFlexicms() });
	}
};

export const POST: APIRoute = async ({ params, request, locals }) => {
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
		});
		return new Response(JSON.stringify({ message: 'Version restored successfully.', doc }), {
			status: 200,
			headers: { 'Content-Type': 'application/json' },
		});
	} catch (error) {
		return handleLocalError({ error, config: flexicmsConfig, global, user: locals.user, context, flexicms: getFlexicms() });
	}
};
