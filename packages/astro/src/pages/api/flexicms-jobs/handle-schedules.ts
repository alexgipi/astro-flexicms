import type { APIRoute } from 'astro';
import { getFlexicms } from '@flexicms/core/local-api';
import { evaluateJobsAccess } from '@flexicms/core/jobs/access';
import { handleRestError } from '@flexicms/core/api/after-error';
import { createHookContext } from '@flexicms/core/hooks/context';
import type { FlexiCmsRequest } from '@flexicms/core/flexi/types';

export const prerender = false;

/**
 * schedules/spec R4 (vía 3 + D6) — `GET /api/flexicms-jobs/handle-schedules`:
 * dispara el scheduler desde fuera del proceso (cron externo, Vercel Cron,
 * uptime pings). Query params: `queue` (default `'default'`) y `allQueues`
 * (ignora `queue`).
 *
 * `jobs.access.run` se evalúa **siempre** (decisión D6: el scheduler comparte
 * access con el runner): patrón serverless `CRON_SECRET` — el access fn custom
 * inspecciona `req.headers` (`Authorization: Bearer`).
 */
export const GET: APIRoute = async (context) => {
	const flexicms = getFlexicms();
	const hookContext = createHookContext();
	const params = context.url.searchParams;

	// El `req` del access expone user (sesión) y headers (CRON_SECRET).
	const req = {
		user: context.locals.user ?? null,
		headers: context.request.headers,
		context: hookContext,
	} as unknown as FlexiCmsRequest;

	try {
		// schedules/spec D6: el endpoint SIEMPRE evalúa `jobs.access.run`
		// (default usuario autenticado) — nunca `overrideAccess: true`.
		await evaluateJobsAccess({ flexicms, operation: 'run', req, overrideAccess: false });

		const result = await flexicms.jobs.handleSchedules({
			queue: params.get('queue') ?? 'default',
			allQueues: params.get('allQueues') === 'true',
			req,
		});
		const scheduled = result.results.filter((r) => r.status === 'scheduled').length;
		const skipped = result.results.filter((r) => r.status === 'skipped').length;
		return new Response(JSON.stringify({ scheduled, skipped, results: result.results }), {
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
