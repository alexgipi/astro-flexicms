import type { ScheduleConfig, TaskConfig, WorkflowConfig } from '../flexi/types';
import type { Queueable } from '../flexi/types';
import type { FlexiCms } from '../local-api/types';
import type { OperationRequest } from '../local-api/types';
import { evaluateJobsAccess, buildJobsAccessRequest } from './access';
import { isCronDue, nextCronOccurrence } from './cron';
import { queueJobOperation } from './operations';
import { JOBS_TABLE, readJobsStats, writeLastScheduled } from './table';
import type {
	HandleSchedulesOptions,
	HandleSchedulesResult,
	JobDoc,
	ScheduleRunResult,
} from './types';
import type { Where } from '@flexicms/db';

/**
 * Scheduler (schedules/spec R3/R4): evaluación **pull-based** (decisión D1) de
 * los schedules vencidos y encolado de su próxima ocurrencia. La ejecución de
 * los jobs encolados es responsabilidad del runner (`../queues/`).
 */

/** Clave estable por schedule (riesgo D6: reordenar el array la invalida). */
export function scheduleKey(kind: 'task' | 'workflow', slug: string, index: number): string {
	return `${kind}:${slug}:${index}`;
}

/** Queueables con schedules declarados, en orden de config. */
function collectQueueables(
	jobsConfig: FlexiCms['config']['jobs'],
): Array<{ kind: 'task' | 'workflow'; slug: string; index: number; schedule: ScheduleConfig; config: TaskConfig | WorkflowConfig }> {
	const out: Array<{ kind: 'task' | 'workflow'; slug: string; index: number; schedule: ScheduleConfig; config: TaskConfig | WorkflowConfig }> = [];
	for (const task of jobsConfig?.tasks ?? []) {
		(task.schedule ?? []).forEach((schedule, index) => {
			out.push({ kind: 'task', slug: task.slug, index, schedule, config: task });
		});
	}
	for (const workflow of jobsConfig?.workflows ?? []) {
		(workflow.schedule ?? []).forEach((schedule, index) => {
			out.push({ kind: 'workflow', slug: workflow.slug, index, schedule, config: workflow });
		});
	}
	return out;
}

/** ¿El job fue encolado por el scheduler? (entry de log `state: 'scheduled'`). */
function isScheduledByScheduler(job: Record<string, unknown>): boolean {
	const log = job.log;
	if (!Array.isArray(log)) return false;
	return log.some((entry) => {
		if (!entry || typeof entry !== 'object') return false;
		return (entry as Record<string, unknown>).state === 'scheduled';
	});
}

/**
 * `countRunnableOrActiveJobsForQueue` (schedules/spec R3.2, decisión D3):
 * cuenta los jobs **runnable** (pendientes sin finalizar, incluidos los
 * programados con `waitUntil` futuro) o **activos** (`processing`) de un
 * task/workflow en una cola. El `beforeSchedule` default la usa con
 * `onlyScheduled: true` (uso canónico de la doc de Payload) para no bloquear
 * schedules por jobs encolados manualmente por el usuario.
 */
export async function countRunnableOrActiveJobsForQueue(args: {
	flexicms: FlexiCms;
	queue: string;
	req?: OperationRequest;
	taskSlug?: string;
	workflowSlug?: string;
	/** Solo cuenta los jobs encolados por el scheduler (log `state: 'scheduled'`). */
	onlyScheduled?: boolean;
}): Promise<number> {
	// Runnable: pendiente sin finalizar (el runner lo recogería al llegar su
	// `waitUntil`; incluye los programados-adelante del propio scheduler).
	const where: Where = {
		queue: { equals: args.queue },
		processing: { equals: false },
		hasError: { equals: false },
		completedAt: { equals: null },
		cancelledAt: { equals: null },
	};
	if (args.taskSlug !== undefined) where.taskSlug = { equals: args.taskSlug };
	if (args.workflowSlug !== undefined) where.workflowSlug = { equals: args.workflowSlug };

	const pending = await args.flexicms.db.list(JOBS_TABLE, { where });
	const active: Where = {
		queue: { equals: args.queue },
		processing: { equals: true },
		completedAt: { equals: null },
		cancelledAt: { equals: null },
	};
	if (args.taskSlug !== undefined) active.taskSlug = { equals: args.taskSlug };
	if (args.workflowSlug !== undefined) active.workflowSlug = { equals: args.workflowSlug };
	const running = await args.flexicms.db.list(JOBS_TABLE, { where: active });

	const rows = [...pending, ...running];
	return args.onlyScheduled === true ? rows.filter(isScheduledByScheduler).length : rows.length;
}

/** Normaliza `lastScheduled` (ISO string o Date según adapter) a Date/null. */
function toDate(value: unknown): Date | null {
	if (value == null) return null;
	if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
	if (typeof value === 'string') {
		const parsed = new Date(value);
		return Number.isNaN(parsed.getTime()) ? null : parsed;
	}
	return null;
}

/**
 * `flexicms.jobs.handleSchedules` (schedules/spec R4): evalúa los schedules
 * vencidos (`lastScheduled` en `flexicms_jobs_stats`, D2 idempotencia por
 * ventana) y encola un job por ocurrencia con `waitUntil` = **próxima**
 * ocurrencia (nunca la vencida histórica). Una ocurrencia por invocación
 * aunque haya varias ventanas pendientes.
 *
 * Con `overrideAccess: false` se evalúa `jobs.access.run` (decisión D6: el
 * scheduler comparte access con el runner).
 */
export async function handleSchedulesOperation(
	flexicms: FlexiCms,
	args: HandleSchedulesOptions,
): Promise<HandleSchedulesResult> {
	await evaluateJobsAccess({
		flexicms,
		operation: 'run',
		req: args.req,
		overrideAccess: args.overrideAccess,
	});

	const queueFilter = args.allQueues === true ? null : (args.queue ?? 'default');
	const queueables = collectQueueables(flexicms.config.jobs)
		.filter((q) => queueFilter === null || q.schedule.queue === queueFilter);

	const stats = await readJobsStats(flexicms.db);
	const lastScheduledMap = ((stats?.lastScheduled as Record<string, unknown> | undefined) ?? {});
	const now = new Date();
	const accessReq = buildJobsAccessRequest(flexicms, flexicms.config, args.req);

	const results: ScheduleRunResult[] = [];
	for (const q of queueables) {
		const key = scheduleKey(q.kind, q.slug, q.index);
		const lastScheduled = toDate(lastScheduledMap[key]);

		// R3.1: evaluación de vencimiento por stats (idempotencia por ventana).
		if (!isCronDue(q.schedule.cron, lastScheduled, now)) {
			results.push({ key, queue: q.schedule.queue, status: 'skipped', reason: 'not-due' });
			continue;
		}

		// R3.2 `beforeSchedule` (default anti-duplicado): si ya hay un job
		// runnable/activo del mismo tipo encolado por el scheduler, salta.
		const queueable: Queueable = {
			...(q.kind === 'task' ? { taskConfig: q.config as TaskConfig } : { workflowConfig: q.config as WorkflowConfig }),
			scheduleConfig: q.schedule,
		};
		const hooks = q.schedule.hooks;
		let input: Record<string, unknown> = {};
		if (hooks?.beforeSchedule) {
			const decision = await hooks.beforeSchedule({ queueable, req: accessReq as never });
			if (decision.shouldSchedule !== true) {
				// Hook custom que decide no encolar: la ventana se marca igual
				// para no re-evaluarla en cada tick.
				await writeLastScheduled(flexicms.db, key, now.toISOString());
				results.push({ key, queue: q.schedule.queue, status: 'skipped', reason: 'hook' });
				continue;
			}
			input = decision.input ?? {};
		} else {
			const duplicates = await countRunnableOrActiveJobsForQueue({
				flexicms,
				queue: q.schedule.queue,
				req: args.req,
				...(q.kind === 'task' ? { taskSlug: q.slug } : { workflowSlug: q.slug }),
				onlyScheduled: true,
			});
			if (duplicates > 0) {
				results.push({ key, queue: q.schedule.queue, status: 'skipped', reason: 'duplicate' });
				continue;
			}
		}

		// R3.3: encola con `waitUntil` = próxima ocurrencia (D riesgo: nunca
		// en el pasado). Operación interna sin re-evaluar access (ya evaluada).
		const waitUntil = nextCronOccurrence(q.schedule.cron, now);
		const job = await queueJobOperation(flexicms, {
			...(q.kind === 'task' ? { task: q.slug } : { workflow: q.slug }),
			input,
			queue: q.schedule.queue,
			...(waitUntil === null ? {} : { waitUntil }),
			// Marca de origen del scheduler: la consume el default
			// `beforeSchedule` con `onlyScheduled: true` (y da trazabilidad).
			log: [{ message: `Scheduled by cron '${q.schedule.cron}'`, state: 'scheduled' }],
			req: args.req,
			overrideAccess: true,
		}) as JobDoc;

		// R3.4 `afterSchedule` (default): actualiza stats; custom para
		// logging/métricas (la stats se actualizan en ambos casos).
		await writeLastScheduled(flexicms.db, key, now.toISOString());
		if (hooks?.afterSchedule) {
			await hooks.afterSchedule({ queueable, req: accessReq as never });
		}

		results.push({ key, queue: q.schedule.queue, status: 'scheduled', jobId: job.id });
	}
	return { results };
}
