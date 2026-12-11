import { describe, expect, it } from 'vitest';
import type { APIContext } from 'astro';
import { getFlexicms } from '@flexicms/core/local-api';
import { JOBS_TABLE, JOBS_STATS_TABLE } from '@flexicms/core/jobs/table';
import { countRunnableOrActiveJobsForQueue } from '@flexicms/core/jobs/scheduler';
import type { FlexiCmsConfig, JobsConfig, TaskConfig } from '@flexicms/core/flexi/types';
import { MemoryDatabase } from '../__helpers/memory-db';

/**
 * spec `specs/jobs-queue/schedules/` — scheduler pull-based (R3 lifecycle,
 * R4 disparadores): vencimiento por `lastScheduled`, anti-duplicado default,
 * hooks custom con input dinámico, `allQueues`, idempotencia por ventana y
 * `waitUntil` de próxima ocurrencia. El endpoint REST y el access (D6) se
 * prueban al final con un `APIContext` sintético (patrón `rest.int.spec.ts`).
 */

import { GET } from '@flexicms/astro/pages/api/flexicms-jobs/handle-schedules';

function makeConfig(db: MemoryDatabase, jobs: JobsConfig): FlexiCmsConfig {
	return {
		name: 'jobs-schedules-test',
		db,
		collections: [{ slug: 'posts', fields: [{ name: 'title', type: 'text' }] }],
		jobs,
	};
}

/** Cron lejano y determinista (1 enero 03:00): vence solo la primera vez. */
const FAR_CRON = '0 3 1 1 *';

/** Resetea la fila única de stats (simula stats perdidos/obsoletos multi-servidor). */
async function resetStats(db: MemoryDatabase): Promise<void> {
	for (const row of await db.list(JOBS_STATS_TABLE)) {
		await db.update(JOBS_STATS_TABLE, row.id as string, { lastScheduled: {} });
	}
}

function makeTask(overrides: Partial<TaskConfig> = {}): TaskConfig[] {
	return [
		{
			slug: 'digest',
			handler: () => ({ output: {} }),
			inputSchema: [{ name: 'day', type: 'text' }],
			schedule: [{ cron: FAR_CRON, queue: 'nightly' }],
			...overrides,
		},
	];
}

describe('flexicms.jobs.handleSchedules — schedules F2 (R3 lifecycle)', () => {
	it('un schedule sin lastScheduled está vencido: encola con waitUntil de próxima ocurrencia y log scheduled', async () => {
		const db = new MemoryDatabase();
		const flexicms = getFlexicms({ config: makeConfig(db, { tasks: makeTask() }) });

		const result = await flexicms.jobs.handleSchedules({ queue: 'nightly' });
		expect(result.results).toHaveLength(1);
		expect(result.results[0].status).toBe('scheduled');
		expect(result.results[0].key).toBe('task:digest:0');

		const jobs = await db.list(JOBS_TABLE);
		expect(jobs).toHaveLength(1);
		expect(jobs[0].taskSlug).toBe('digest');
		expect(jobs[0].queue).toBe('nightly');
		// R3.3: `waitUntil` = próxima ocurrencia (futura), no la vencida.
		const waitUntil = jobs[0].waitUntil as Date;
		expect(waitUntil.getTime()).toBeGreaterThan(Date.now());
		const log = jobs[0].log as Array<{ state?: string }>;
		expect(log.some((entry) => entry.state === 'scheduled')).toBe(true);
	});

	it('idempotencia por ventana: la segunda invocación no duplica (not-due)', async () => {
		const db = new MemoryDatabase();
		const flexicms = getFlexicms({ config: makeConfig(db, { tasks: makeTask() }) });

		await flexicms.jobs.handleSchedules({ queue: 'nightly' });
		const second = await flexicms.jobs.handleSchedules({ queue: 'nightly' });
		expect(second.results[0].status).toBe('skipped');
		expect(second.results[0].reason).toBe('not-due');
		expect(await db.list(JOBS_TABLE)).toHaveLength(1);
	});

	it('anti-duplicado default: con stats obsoletos, un job scheduled pendiente bloquea (duplicate)', async () => {
		const db = new MemoryDatabase();
		const flexicms = getFlexicms({ config: makeConfig(db, { tasks: makeTask() }) });

		await flexicms.jobs.handleSchedules({ queue: 'nightly' });
		// Simula stats perdidos/obsoletos (multi-servidor): la ventana vuelve a
		// parecer vencida, pero el job scheduled aún pendiente la cubre.
		await resetStats(db);

		const second = await flexicms.jobs.handleSchedules({ queue: 'nightly' });
		expect(second.results[0].status).toBe('skipped');
		expect(second.results[0].reason).toBe('duplicate');
		expect(await db.list(JOBS_TABLE)).toHaveLength(1);
	});

	it('un job encolado manualmente no bloquea el schedule (onlyScheduled)', async () => {
		const db = new MemoryDatabase();
		const flexicms = getFlexicms({ config: makeConfig(db, { tasks: makeTask() }) });
		await flexicms.jobs.queue({ task: 'digest', input: { day: 'manual' }, queue: 'nightly' });
		// Stats vacíos (ventana vencida): el manual no debe bloquear el schedule.
		await resetStats(db);

		const result = await flexicms.jobs.handleSchedules({ queue: 'nightly' });
		expect(result.results[0].status).toBe('scheduled');
		expect(await db.list(JOBS_TABLE)).toHaveLength(2);
	});

	it('beforeSchedule custom permite overlapping y devuelve input dinámico; false salta la ventana', async () => {
		const seen: string[] = [];
		const db = new MemoryDatabase();
		const tasks = makeTask({
			schedule: [
				{
					cron: FAR_CRON,
					queue: 'nightly',
					hooks: {
						beforeSchedule: async () => {
							seen.push('before');
							return { shouldSchedule: seen.length < 3, input: { day: 'dynamic' } };
						},
					},
				},
			],
		}) as JobsConfig['tasks'];
		const flexicms = getFlexicms({ config: makeConfig(db, { tasks }) });

		const first = await flexicms.jobs.handleSchedules({ queue: 'nightly' });
		expect(first.results[0].status).toBe('scheduled');
		const jobs = await db.list(JOBS_TABLE);
		// Input dinámico del hook (R3.2), validado igual que el manual.
		expect((jobs[0].input as Record<string, unknown>).day).toBe('dynamic');

		// Overlapping permitido: el hook ignora el anti-duplicado; el segundo
		// encola aunque el primero siga pendiente (stats reseteados para forzar
		// la ventana).
		await resetStats(db);
		const second = await flexicms.jobs.handleSchedules({ queue: 'nightly' });
		expect(second.results[0].status).toBe('scheduled');
		expect(await db.list(JOBS_TABLE)).toHaveLength(2);

		// shouldSchedule: false consume la ventana (skipped por decisión del hook).
		await resetStats(db);
		const third = await flexicms.jobs.handleSchedules({ queue: 'nightly' });
		expect(third.results[0].status).toBe('skipped');
		expect(third.results[0].reason).toBe('hook');
		expect(await db.list(JOBS_TABLE)).toHaveLength(2);
	});

	it('afterSchedule custom corre tras el encolado', async () => {
		const after: string[] = [];
		const db = new MemoryDatabase();
		const tasks = makeTask({
			schedule: [
				{
					cron: FAR_CRON,
					queue: 'nightly',
					hooks: { afterSchedule: async () => { after.push('after'); } },
				},
			],
		}) as JobsConfig['tasks'];
		const flexicms = getFlexicms({ config: makeConfig(db, { tasks }) });

		await flexicms.jobs.handleSchedules({ queue: 'nightly' });
		expect(after).toEqual(['after']);
	});

	it('queue filtra por cola y allQueues evalúa todas', async () => {
		const db = new MemoryDatabase();
		const jobs: JobsConfig = {
			tasks: [
				{
					slug: 'a',
					handler: () => ({ output: {} }),
					schedule: [{ cron: FAR_CRON, queue: 'queue-a' }],
				},
				{
					slug: 'b',
					handler: () => ({ output: {} }),
					schedule: [{ cron: FAR_CRON, queue: 'queue-b' }],
				},
			],
		};
		const flexicms = getFlexicms({ config: makeConfig(db, jobs) });

		const onlyA = await flexicms.jobs.handleSchedules({ queue: 'queue-a' });
		expect(onlyA.results.map((r) => r.key)).toEqual(['task:a:0']);

		const rest = await flexicms.jobs.handleSchedules({ allQueues: true });
		// `a` ya se encoló y su ventana no ha vencido (not-due); `b` sí se
		// programa. Los resultados incluyen ambos, con su estado.
		expect(rest.results.map((r) => `${r.key}:${r.status}`)).toEqual(['task:a:0:skipped', 'task:b:0:scheduled']);
	});

	it('workflows también se schedulean (paridad con tasks)', async () => {
		const db = new MemoryDatabase();
		const flexicms = getFlexicms({ config: makeConfig(db, {
			workflows: [
				{
					slug: 'nightly-flow',
					handler: () => {},
					schedule: [{ cron: FAR_CRON, queue: 'flows' }],
				},
			],
		}) });

		const result = await flexicms.jobs.handleSchedules({ queue: 'flows' });
		expect(result.results[0].status).toBe('scheduled');
		expect(result.results[0].key).toBe('workflow:nightly-flow:0');
		const jobs = await db.list(JOBS_TABLE);
		expect(jobs[0].workflowSlug).toBe('nightly-flow');
	});

	it('cron de 6 campos (segundos) es aceptado por el parser compartido', async () => {
		const db = new MemoryDatabase();
		const flexicms = getFlexicms({ config: makeConfig(db, {
			tasks: [
				{
					slug: 'every-second',
					handler: () => ({ output: {} }),
					// 6 campos con segundos: dispara cada segundo.
					schedule: [{ cron: '* * * * * *', queue: 'fast' }],
				},
			],
		}) });

		const result = await flexicms.jobs.handleSchedules({ queue: 'fast' });
		expect(result.results[0].status).toBe('scheduled');
		const jobs = await db.list(JOBS_TABLE);
		const waitUntil = jobs[0].waitUntil as Date;
		expect(waitUntil.getTime()).toBeGreaterThan(Date.now());
		expect(waitUntil.getTime()).toBeLessThan(Date.now() + 2000);
	});

	it('countRunnableOrActiveJobsForQueue: onlyScheduled separa los del scheduler de los manuales', async () => {
		const db = new MemoryDatabase();
		const flexicms = getFlexicms({ config: makeConfig(db, { tasks: makeTask() }) });
		await flexicms.jobs.queue({ task: 'digest', input: { day: 'manual' }, queue: 'nightly' });
		await flexicms.jobs.handleSchedules({ queue: 'nightly' });

		const scheduled = await countRunnableOrActiveJobsForQueue({
			flexicms,
			queue: 'nightly',
			taskSlug: 'digest',
			onlyScheduled: true,
		});
		expect(scheduled).toBe(1);

		const all = await countRunnableOrActiveJobsForQueue({
			flexicms,
			queue: 'nightly',
			taskSlug: 'digest',
		});
		expect(all).toBe(2);
	});

	it('overrideAccess: false anónimo deniega con 403 (jobs.access.run, decisión D6)', async () => {
		const db = new MemoryDatabase();
		const flexicms = getFlexicms({ config: makeConfig(db, {
			tasks: makeTask(),
			access: { run: ({ req }) => Boolean(req.user) },
		}) });

		// La denegación ocurre antes de evaluar la ventana: no se encola nada.
		await expect(
			flexicms.jobs.handleSchedules({ queue: 'nightly', overrideAccess: false }),
		).rejects.toMatchObject({ status: 403 });

		// access.run custom permite la operación con usuario autenticado.
		const result = await flexicms.jobs.handleSchedules({
			queue: 'nightly',
			req: { user: { id: 'u1' } } as never,
			overrideAccess: false,
		});
		expect(result.results[0].status).toBe('scheduled');
	});
});

function makeContext(over: { url?: string; user?: Record<string, unknown> | null } = {}): APIContext {
	const url = new URL(over.url ?? 'http://localhost/api/flexicms-jobs/handle-schedules');
	return {
		params: {},
		url,
		request: new Request(url.toString()),
		locals: { user: over.user ?? null },
	} as unknown as APIContext;
}

describe('GET /api/flexicms-jobs/handle-schedules — schedules F3 (R4 vía 3, D6)', () => {
	it('200 con user autenticado y evalúa los schedules de la cola pedida', async () => {
		const db = new MemoryDatabase();
		const flexicms = getFlexicms({ config: makeConfig(db, { tasks: makeTask() }) });

		const response = await GET(makeContext({ user: { id: 'u1' }, url: 'http://localhost/api/flexicms-jobs/handle-schedules?queue=nightly' }));
		expect(response.status).toBe(200);
		const body = (await response.json()) as { scheduled: number; skipped: number };
		expect(body.scheduled).toBe(1);
		expect(body.skipped).toBe(0);
	});

	it('anónimo deniega con 403 sin encolar nada', async () => {
		const db = new MemoryDatabase();
		const flexicms = getFlexicms({ config: makeConfig(db, { tasks: makeTask() }) });

		const response = await GET(makeContext());
		expect(response.status).toBe(403);
		const rows = await db.list(JOBS_TABLE);
		expect(rows).toHaveLength(0);
	});
});
