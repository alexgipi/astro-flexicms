import { describe, expect, it, vi } from 'vitest';
import { getFlexicms } from '@flexicms/core/local-api';
import { resolveAutoRunEntries, runAutoRunTick } from '@flexicms/core/jobs/auto-run';
import { isServerlessEnvironment, startAutoRun } from '@flexicms/astro/jobs/auto-run';
import type { AutoRunTimer } from '@flexicms/astro/jobs/auto-run';
import type { FlexiCmsConfig, JobsConfig, TaskConfig } from '@flexicms/core/flexi/types';
import { MemoryDatabase } from '../__helpers/memory-db';

/**
 * spec `specs/jobs-queue/queues/` F4 — `autoRun` / `shouldAutoRun`: resolución
 * de entradas, tick (schedules + run, `disableScheduling`, `limit`, salto) y
 * timers de la integración de Astro (D1: el core no arranca timers).
 */

const FAR_CRON = '0 3 1 1 *';

function makeConfig(db: MemoryDatabase, jobs: JobsConfig): FlexiCmsConfig {
	return {
		name: 'jobs-auto-run-test',
		db,
		collections: [{ slug: 'posts', fields: [{ name: 'title', type: 'text' }] }],
		jobs,
	};
}

const digestTask: TaskConfig = {
	slug: 'digest',
	handler: () => ({ output: {} }),
	schedule: [{ cron: FAR_CRON, queue: 'nightly' }],
};

function workerTask(seen: string[]): TaskConfig {
	return {
		slug: 'worker',
		handler: async ({ input }) => {
			seen.push(String(input.id));
			return { output: {} };
		},
	};
}

describe('resolveAutoRunEntries — queues F4 (R3)', () => {
	it('acepta array y función (flexicms) => array', async () => {
		const db = new MemoryDatabase();
		const arrayConfig = getFlexicms({
			config: makeConfig(db, { autoRun: [{ cron: FAR_CRON, queue: 'nightly', limit: 3 }] }),
		});
		expect(await resolveAutoRunEntries(arrayConfig)).toEqual([{ cron: FAR_CRON, queue: 'nightly', limit: 3 }]);

		const fnConfig = getFlexicms({
			config: makeConfig(db, { autoRun: async (flexicms) => [{ cron: FAR_CRON, queue: flexicms.config.name }] }),
		});
		expect(await resolveAutoRunEntries(fnConfig)).toEqual([{ cron: FAR_CRON, queue: 'jobs-auto-run-test' }]);
	});

	it('sin autoRun devuelve [] y rechaza crons inválidos de la forma función', async () => {
		const db = new MemoryDatabase();
		const none = getFlexicms({ config: makeConfig(db, {}) });
		expect(await resolveAutoRunEntries(none)).toEqual([]);

		const invalid = getFlexicms({ config: makeConfig(db, { autoRun: () => [{ cron: 'nope' }] }) });
		await expect(resolveAutoRunEntries(invalid)).rejects.toThrow('cron invalido');
	});
});

describe('runAutoRunTick — queues F4 (R2/R3)', () => {
	it('tick por defecto encola los schedules vencidos y ejecuta los jobs de la cola', async () => {
		const db = new MemoryDatabase();
		const seen: string[] = [];
		const flexicms = getFlexicms({
			config: makeConfig(db, { tasks: [digestTask, workerTask(seen)] }),
		});
		await flexicms.jobs.queue({ task: 'worker', input: { id: 'manual' }, queue: 'nightly' });

		const result = await runAutoRunTick(flexicms, { cron: FAR_CRON, queue: 'nightly' });
		expect(result).toEqual({ ran: true, queue: 'nightly', scheduled: 1, executed: 1, failed: 0 });
		expect(seen).toEqual(['manual']);
		// El job del schedule se encoló con `waitUntil` futuro: no corre en este tick.
		const jobs = await db.list('flexicms_jobs');
		expect(jobs.some((job) => job.taskSlug === 'digest')).toBe(true);
	});

	it('disableScheduling salta handleSchedules y solo ejecuta jobs', async () => {
		const db = new MemoryDatabase();
		const seen: string[] = [];
		const flexicms = getFlexicms({ config: makeConfig(db, { tasks: [digestTask, workerTask(seen)] }) });
		await flexicms.jobs.queue({ task: 'worker', input: { id: 'solo-run' }, queue: 'nightly' });

		const result = await runAutoRunTick(flexicms, { cron: FAR_CRON, queue: 'nightly', disableScheduling: true });
		expect(result).toEqual({ ran: true, queue: 'nightly', scheduled: 0, executed: 1, failed: 0 });
		expect(seen).toEqual(['solo-run']);
		expect((await db.list('flexicms_jobs')).some((job) => job.taskSlug === 'digest')).toBe(false);
	});

	it('shouldAutoRun: false salta el tick sin encolar ni ejecutar', async () => {
		const db = new MemoryDatabase();
		const seen: string[] = [];
		let evaluated = 0;
		const flexicms = getFlexicms({
			config: makeConfig(db, {
				tasks: [digestTask, workerTask(seen)],
				shouldAutoRun: () => {
					evaluated++;
					return false;
				},
			}),
		});
		await flexicms.jobs.queue({ task: 'worker', input: { id: 'skip' }, queue: 'nightly' });

		const result = await runAutoRunTick(flexicms, { cron: FAR_CRON, queue: 'nightly' });
		expect(result.ran).toBe(false);
		expect(evaluated).toBe(1);
		expect(seen).toEqual([]);
		expect((await db.list('flexicms_jobs'))).toHaveLength(1);
	});

	it('limit recorta el lote de cada tick', async () => {
		const db = new MemoryDatabase();
		const seen: string[] = [];
		const flexicms = getFlexicms({ config: makeConfig(db, { tasks: [workerTask(seen)] }) });
		await flexicms.jobs.queue({ task: 'worker', input: { id: '1' }, queue: 'nightly' });
		await flexicms.jobs.queue({ task: 'worker', input: { id: '2' }, queue: 'nightly' });

		const result = await runAutoRunTick(flexicms, { cron: FAR_CRON, queue: 'nightly', limit: 1, disableScheduling: true });
		expect(result.executed).toBe(1);
		expect(seen).toEqual(['1']);
		expect((await db.list('flexicms_jobs')).filter((job) => job.completedAt == null)).toHaveLength(1);
	});
});

describe('startAutoRun — integración de Astro (D1)', () => {
	it('programa un timer por entrada, ejecuta el tick y se reprograma; stop cancela', async () => {
		const db = new MemoryDatabase();
		const seen: string[] = [];
		const flexicms = getFlexicms({
			config: makeConfig(db, {
				tasks: [workerTask(seen)],
				autoRun: [{ cron: FAR_CRON, queue: 'nightly', disableScheduling: true }],
			}),
		});
		await flexicms.jobs.queue({ task: 'worker', input: { id: 'timer' }, queue: 'nightly' });

		const armed: Array<{ ms: number; cancelled: boolean; run: () => void }> = [];
		const controller = await startAutoRun({
			flexicms,
			allowServerless: true,
			now: () => new Date('2026-06-01T00:00:00Z'),
			logger: { info: () => {}, error: () => {}, warn: () => {} },
			schedule: (ms, run): AutoRunTimer => {
				const timer = { ms, cancelled: false, run };
				armed.push(timer);
				return { cancel: () => { timer.cancelled = true; } };
			},
		});

		expect(armed).toHaveLength(1);
		expect(armed[0].ms).toBeGreaterThan(0);
		armed[0].run();
		await vi.waitFor(() => expect(seen).toEqual(['timer']));
		expect(armed).toHaveLength(2); // se reprograma tras el tick

		controller.stop();
		// El primer timer ya disparó (salió del set); solo se cancela el pendiente.
		expect(armed[1].cancelled).toBe(true);
		armed[1].run();
		await vi.waitFor(() => expect(armed).toHaveLength(2)); // stopped: no rearma
	});

	it('detecta entornos serverless conocidos', () => {
		expect(isServerlessEnvironment({})).toBe(false);
		expect(isServerlessEnvironment({ VERCEL: '1' })).toBe(true);
		expect(isServerlessEnvironment({ AWS_LAMBDA_FUNCTION_NAME: 'fn' })).toBe(true);
		expect(isServerlessEnvironment({ CF_PAGES: '1' })).toBe(true);
	});
});
