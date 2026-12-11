import type { APIRoute } from 'astro';
import { getFlexicms } from '@flexicms/core/local-api';
import { evaluateJobsAccess } from '@flexicms/core/jobs/access';
import { handleRestError } from '@flexicms/core/api/after-error';
import { createHookContext } from '@flexicms/core/hooks/context';
import type { FlexiCmsRequest } from '@flexicms/core/flexi/types';

export const prerender = false;

/**
 * queues/spec R2 (vía 3) + R5 — `GET /api/flexicms-jobs/run`: dispara el runner
 * desde fuera del proceso (cron externo, Vercel Cron, uptime pings). Query
 * params parity con Payload: `limit` (default 10), `queue` (default
 * `'default'`), `allQueues` (ignora `queue`) y `disableScheduling` (default
 * `false`: el endpoint también dispara `handleSchedules` de la cola, doble
 * propósito parity Payload; schedules/spec R4 vía 3).
 *
 * `jobs.access.run` se evalúa **siempre** (a diferencia de la Local API, que
 * solo lo hace con `overrideAccess: false`): patrón serverless `CRON_SECRET`
 * — el access fn custom inspecciona `req.headers` (`Authorization: Bearer`).
 */
export const GET: APIRoute = async (context) => {
	const flexicms = getFlexicms();
	const hookContext = createHookContext();
	const params = context.url.searchParams;
	const limitRaw = Number(params.get('limit') ?? '10');
	const args = {
		queue: params.get('queue') ?? 'default',
		limit: Number.isInteger(limitRaw) && limitRaw > 0 ? limitRaw : 10,
		allQueues: params.get('allQueues') === 'true',
		// Aceptado por contrato (R2 vía 3); el manejo de schedules llega con
		// `../schedules/` y ya está cableado: `false` (default) también dispara
		// `handleSchedules` de la cola antes de ejecutar.
		disableScheduling: params.get('disableScheduling') === 'true',
	};

	// El `req` del access expone user (sesión) y headers (CRON_SECRET).
	const req = {
		user: context.locals.user ?? null,
		headers: context.request.headers,
		context: hookContext,
	} as unknown as FlexiCmsRequest;

	try {
		// queues/spec R5: el endpoint SIEMPRE evalúa `jobs.access.run` (default
		// usuario autenticado) — nunca `overrideAccess: true`.
		await evaluateJobsAccess({ flexicms, operation: 'run', req, overrideAccess: false });

		// queues/spec R2/R5 (doble propósito, parity Payload): por defecto el
		// endpoint también dispara el scheduler de la cola; `disableScheduling`
		// lo limita a ejecutar (schedules/spec R4 vía 3, D6: mismo access).
		let scheduled = 0;
		if (args.disableScheduling !== true) {
			const schedulesResult = await flexicms.jobs.handleSchedules({
				queue: args.queue,
				allQueues: args.allQueues,
				req,
			});
			scheduled = schedulesResult.results.filter((r) => r.status === 'scheduled').length;
		}

		const result = await flexicms.jobs.run({
			queue: args.queue,
			limit: args.limit,
			allQueues: args.allQueues,
			req,
		});
		const executed = result.results.filter((job) => job.status !== 'skipped').length;
		const failed = result.results.filter((job) => job.status === 'failed').length;
		return new Response(JSON.stringify({ executed, failed, scheduled, results: result.results }), {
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
