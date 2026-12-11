import { describe, expect, it } from 'vitest';
import { createFlexicms } from '@flexicms/core/local-api';
import { JOBS_TABLE } from '@flexicms/core/jobs/table';
import type { FlexiCms } from '@flexicms/core/local-api';
import type { FlexiCmsConfig, JobsConfig, TaskConfig, WorkflowConfig } from '@flexicms/core/flexi/types';
import { MemoryDatabase } from '../__helpers/memory-db';

/**
 * spec `specs/jobs-queue/workflows/` F2 (R2–R6) — invoker runtime de workflows:
 * `tasks.<slug>(taskId, { input })` e `inlineTask(taskId, { task })` ejecutan
 * en orden `await` con `req.flexicms`, cachean por `(slug, taskId)` en
 * `job.taskStatus` y reanudan desde el punto de fallo (R3): el handler entero
 * se re-corre pero los tasks `complete` devuelven output cacheado sin repetir
 * efectos. `retries` de workflow (R6): herencia y `0` anulando tasks.
 */

type TaskInvoker = (taskId: string, args: { input: Record<string, unknown> }) => Promise<{ output: unknown }>;
type Invokers = Record<string, TaskInvoker>;

function instance(db: MemoryDatabase, jobs: JobsConfig): FlexiCms {
	const config: FlexiCmsConfig = {
		name: 'jobs-workflows-test',
		db,
		collections: [{ slug: 'posts', fields: [{ name: 'title', type: 'text' }] }],
		jobs,
	};
	return createFlexicms(config);
}

function asInvokers(tasks: unknown): Invokers {
	return tasks as Invokers;
}

describe('workflows — invoker runtime y orden (R2)', () => {
	it('tasks.<slug> ejecutan en orden await y el output pasa entre tasks (ambas vías R5)', async () => {
		const db = new MemoryDatabase();
		const order: string[] = [];
		const jobs: JobsConfig = {
			tasks: [
				{
					slug: 'produce',
					inputSchema: [{ name: 'seed', type: 'text', required: true }],
					handler: ({ input }) => {
						order.push('produce');
						return { output: { value: `prod:${String((input as Record<string, unknown>).seed)}` } };
					},
				},
				{
					slug: 'consume',
					inputSchema: [{ name: 'value', type: 'text', required: true }],
					handler: ({ input }) => {
						order.push(`consume:${String((input as Record<string, unknown>).value)}`);
						return { output: {} };
					},
				},
			],
			workflows: [{
				slug: 'pipeline',
				inputSchema: [{ name: 'seed', type: 'text', required: true }],
				handler: async ({ tasks, job }) => {
					const invokers = asInvokers(tasks);
					const first = await invokers['produce']('p1', { input: { seed: 's1' } });
					// Vía retorno y vía `job.taskStatus` (R5).
					const fromStatus = (job as { taskStatus: Record<string, Record<string, { output: unknown }>> })
						.taskStatus?.produce?.p1?.output;
					expect(fromStatus).toEqual(first.output);
					await invokers['consume']('c1', { input: { value: (first.output as { value: string }).value } });
				},
			}],
		};
		const flexicms = instance(db, jobs);
		const job = await flexicms.jobs.queue({ workflow: 'pipeline', input: { seed: 's1' } });
		const { results } = await flexicms.jobs.run({});
		expect(results[0]).toMatchObject({ id: job.id, status: 'succeeded' });
		expect(order).toEqual(['produce', 'consume:prod:s1']);

		const stored = (await db.get(JOBS_TABLE, job.id)) as Record<string, unknown>;
		const status = stored.taskStatus as Record<string, Record<string, { output: unknown; complete: boolean; totalTried: number }>>;
		expect(status.produce.p1).toMatchObject({ complete: true, output: { value: 'prod:s1' }, totalTried: 1 });
		expect(status.consume.c1).toMatchObject({ complete: true });
	});

	it('inlineTask persiste bajo taskStatus.inline y cachea por taskId (R4)', async () => {
		const db = new MemoryDatabase();
		const runs: number[] = [];
		const jobs: JobsConfig = {
			workflows: [{
				slug: 'inline-flow',
				inputSchema: [],
				handler: async ({ inlineTask }) => {
					const invoker = inlineTask as (id: string, args: { task: () => { output: unknown } }) => Promise<{ output: unknown }>;
					const first = await invoker('setup', { task: () => { runs.push(1); return { output: { ready: true } }; } });
					expect(first.output).toEqual({ ready: true });
					// Segunda invocación con el mismo taskId: cacheada, sin re-ejecutar.
					const cached = await invoker('setup', { task: () => { runs.push(2); return { output: { ready: true } }; } });
					expect(cached.output).toEqual({ ready: true });
				},
			}],
		};
		const flexicms = instance(db, jobs);
		const job = await flexicms.jobs.queue({ workflow: 'inline-flow', input: {} });
		const { results } = await flexicms.jobs.run({});
		expect(results[0].status).toBe('succeeded');
		expect(runs).toEqual([1]);
		const stored = (await db.get(JOBS_TABLE, job.id)) as Record<string, unknown>;
		const inline = (stored.taskStatus as Record<string, Record<string, { output: unknown }>>).inline;
		expect(inline.setup.output).toEqual({ ready: true });
	});

	it('invocar un task inexistente falla el intento con error descriptivo', async () => {
		const db = new MemoryDatabase();
		const jobs: JobsConfig = {
			workflows: [{
				slug: 'broken',
				inputSchema: [],
				handler: async ({ tasks }) => {
					await asInvokers(tasks)['ghost']('g1', { input: {} });
				},
			}],
		};
		const flexicms = instance(db, jobs);
		const job = await flexicms.jobs.queue({ workflow: 'broken', input: {} });
		const { results } = await flexicms.jobs.run({});
		expect(results[0]).toMatchObject({ status: 'failed' });
		const stored = (await db.get(JOBS_TABLE, job.id)) as Record<string, unknown>;
		expect(String(stored.error)).toMatch(/no existe en jobs\.tasks/);
	});
});

describe('workflows — reanudación desde el punto de fallo (R3/R4 tasks)', () => {
	it('fallo + reintento: tasks complete devuelven output cacheado sin re-ejecutar lógica', async () => {
		const db = new MemoryDatabase();
		const sideEffects: string[] = [];
		let failSecond = true;
		const jobs: JobsConfig = {
			workflows: [{ slug: 'resumable', inputSchema: [], retries: 1, handler: () => {} }],
			tasks: [
				{
					slug: 'heavy',
					inputSchema: [],
					handler: () => {
						sideEffects.push('heavy');
						return { output: { payload: 'heavy-result' } };
					},
				},
				{
					slug: 'fragile',
					inputSchema: [],
					handler: () => {
						sideEffects.push('fragile');
						if (failSecond) throw new Error('fragile boom');
						return { output: {} };
					},
				},
			],
		};
		// El workflow se construye tras las tasks para poder referenciarlas.
		(jobs.workflows as WorkflowConfig[])[0].handler = async ({ tasks }) => {
			const invokers = asInvokers(tasks);
			const heavy = await invokers['heavy']('h1', { input: {} });
			expect((heavy.output as { payload: string }).payload).toBe('heavy-result');
			await invokers['fragile']('f1', { input: {} });
		};
		const flexicms = instance(db, jobs);
		const job = await flexicms.jobs.queue({ workflow: 'resumable', input: {} });

		// Primera corrida: heavy pasa, fragile falla → reintento del job.
		const first = await flexicms.jobs.run({});
		expect(first.results[0]).toMatchObject({ status: 'failed', error: 'fragile boom' });
		const afterFirst = await db.get(JOBS_TABLE, job.id);
		expect(afterFirst).toMatchObject({ processing: false, hasError: false, totalTried: 1 });

		// Segunda corrida: el handler entero se re-corre, pero `heavy` está
		// `complete` y devuelve el output cacheado — sin repetir efectos.
		failSecond = false;
		const second = await flexicms.jobs.run({});
		expect(second.results[0]).toMatchObject({ status: 'succeeded' });
		expect(sideEffects).toEqual(['heavy', 'fragile', 'fragile']);
		const stored = (await db.get(JOBS_TABLE, job.id)) as Record<string, unknown>;
		expect(stored).toMatchObject({ completedAt: expect.anything(), hasError: false });
		const status = stored.taskStatus as Record<string, Record<string, { totalTried: number; complete: boolean }>>;
		expect(status.heavy.h1).toMatchObject({ complete: true, totalTried: 1 });
		expect(status.fragile.f1).toMatchObject({ complete: true, totalTried: 2 });
	});

	it('shouldRestore: false re-ejecuta el task aunque estuviera complete (R4 tasks)', async () => {
		const db = new MemoryDatabase();
		const executions: string[] = [];
		const jobs: JobsConfig = {
			workflows: [{ slug: 'no-restore', inputSchema: [], retries: 1, handler: () => {} }],
			tasks: [
				{
					slug: 'always-rerun',
					inputSchema: [],
					retries: { shouldRestore: false },
					handler: () => {
						executions.push('rerun');
						return { output: { n: executions.length } };
					},
				},
				{
					slug: 'trip',
					inputSchema: [],
					handler: () => {
						executions.push('trip');
						throw new Error('trip');
					},
				},
			],
		};
		(jobs.workflows as WorkflowConfig[])[0].handler = async ({ tasks }) => {
			const invokers = asInvokers(tasks);
			await invokers['always-rerun']('r1', { input: {} });
			await invokers['trip']('t1', { input: {} });
		};
		const flexicms = instance(db, jobs);
		await flexicms.jobs.queue({ workflow: 'no-restore', input: {} });
		await flexicms.jobs.run({});
		await flexicms.jobs.run({});
		// El task con shouldRestore: false se re-ejecutó en la segunda corrida.
		expect(executions.filter((e) => e === 'rerun')).toHaveLength(2);
	});

	it('shouldRestore como función evalúa con el input de la invocación', async () => {
		const db = new MemoryDatabase();
		const executions: number[] = [];
		let seenInput: unknown;
		const jobs: JobsConfig = {
			workflows: [{ slug: 'fn-restore', inputSchema: [], retries: 1, handler: () => {} }],
			tasks: [
				{
					slug: 'conditional',
					inputSchema: [{ name: 'mode', type: 'text' }],
					retries: {
						shouldRestore: ({ input }) => {
							seenInput = input;
							return (input as Record<string, unknown>).mode === 'restore';
						},
					},
					handler: () => {
						executions.push(1);
						return { output: {} };
					},
				},
				{
					slug: 'trip',
					inputSchema: [],
					handler: () => {
						throw new Error('trip');
					},
				},
			],
		};
		(jobs.workflows as WorkflowConfig[])[0].handler = async ({ tasks }) => {
			const invokers = asInvokers(tasks);
			await invokers['conditional']('c1', { input: { mode: 'rerun' } });
			await invokers['trip']('t1', { input: {} });
		};
		const flexicms = instance(db, jobs);
		await flexicms.jobs.queue({ workflow: 'fn-restore', input: {} });
		await flexicms.jobs.run({});
		await flexicms.jobs.run({});
		expect(executions).toHaveLength(2);
		expect((seenInput as Record<string, unknown>).mode).toBe('rerun');
	});
});

describe('workflows — retries a nivel de workflow (R6)', () => {
	it('un task sin retries propios hereda los del workflow', async () => {
		const db = new MemoryDatabase();
		let attempts = 0;
		const jobs: JobsConfig = {
			workflows: [{
				slug: 'inherited',
				inputSchema: [],
				retries: 2,
				handler: async ({ tasks }) => {
					attempts += 1;
					throw new Error('always fails');
				},
			}],
		};
		const flexicms = instance(db, jobs);
		await flexicms.jobs.queue({ workflow: 'inherited', input: {} });
		await flexicms.jobs.run({});
		await flexicms.jobs.run({});
		await flexicms.jobs.run({});
		// 1 intento + 2 reintentos heredados del workflow.
		expect(attempts).toBe(3);
		const rows = await db.list(JOBS_TABLE);
		expect(rows[0]).toMatchObject({ hasError: true, totalTried: 3 });
	});

	it('retries: 0 del workflow anula los retries del task', async () => {
		const db = new MemoryDatabase();
		const taskRuns: number[] = [];
		const jobs: JobsConfig = {
			workflows: [{ slug: 'strict-flow', inputSchema: [], retries: 0, handler: () => {} }],
			tasks: [
				{
					slug: 'eager',
					inputSchema: [],
					retries: 5,
					handler: () => {
						taskRuns.push(1);
						throw new Error('no luck');
					},
				},
			],
		};
		(jobs.workflows as WorkflowConfig[])[0].handler = async ({ tasks }) => {
			await asInvokers(tasks)['eager']('e1', { input: {} });
		};
		const flexicms = instance(db, jobs);
		await flexicms.jobs.queue({ workflow: 'strict-flow', input: {} });
		const first = await flexicms.jobs.run({});
		expect(first.results[0]).toMatchObject({ status: 'failed' });
		const rows = await db.list(JOBS_TABLE);
		expect(rows[0]).toMatchObject({ hasError: true, totalTried: 1 });
		// El reintento no ocurre: el job ya no es elegible.
		const second = await flexicms.jobs.run({});
		expect(second.results).toHaveLength(0);
		expect(taskRuns).toHaveLength(1);
	});
});
