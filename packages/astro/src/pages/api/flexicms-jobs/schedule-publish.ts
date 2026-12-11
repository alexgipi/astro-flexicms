import type { APIRoute } from 'astro';
import { getFlexicms } from '@flexicms/core/local-api';
import { handleRestError } from '@flexicms/core/api/after-error';
import { createHookContext } from '@flexicms/core/hooks/context';
import type { FlexiCmsRequest } from '@flexicms/core/flexi/types';

export const prerender = false;

/**
 * versions/spec V4.11 — `POST /api/flexicms-jobs/schedule-publish`: el Admin
 * encola publish/unpublish futuro con `waitUntil` vía `flexicms.jobs.schedulePublish`.
 * `overrideAccess: false` evalúa `jobs.access.queue` con el usuario de sesión;
 * la ejecución posterior la hace el worker con identidad de sistema.
 */
export const POST: APIRoute = async (context) => {
	const flexicms = getFlexicms();
	const hookContext = createHookContext();
	const req = {
		user: context.locals.user ?? null,
		headers: context.request.headers,
		context: hookContext,
	} as unknown as FlexiCmsRequest;

	try {
		const body = (await context.request.json()) as Record<string, unknown>;
		const job = await flexicms.jobs.schedulePublish({
			...(typeof body.collection === 'string' ? { collection: body.collection } : {}),
			...(typeof body.global === 'string' ? { global: body.global } : {}),
			...(typeof body.id === 'string' ? { id: body.id } : {}),
			status: body.status as 'published' | 'draft',
			waitUntil: String(body.waitUntil ?? ''),
			allLocales: body.allLocales === true,
			req,
			overrideAccess: false,
		});
		return new Response(JSON.stringify({ id: job.id, waitUntil: job.waitUntil }), {
			status: 200,
			headers: { 'Content-Type': 'application/json' },
		});
	} catch (error) {
		return handleRestError({
			error,
			config: flexicms.config,
			user: context.locals.user ?? null,
			context: hookContext,
			flexicms,
		});
	}
};
