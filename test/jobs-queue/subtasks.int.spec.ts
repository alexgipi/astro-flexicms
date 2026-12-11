import { describe, expect, it } from 'vitest';
import { createFlexicms } from '@flexicms/core/local-api';
import { JOBS_TABLE } from '@flexicms/core/jobs/table';
import type { FlexiCms } from '@flexicms/core/local-api';
import type { FlexiCmsConfig, JobsConfig, WorkflowConfig } from '@flexicms/core/flexi/types';
import { MemoryDatabase } from '../__helpers/memory-db';

/**
 * spec `specs/jobs-queue/tasks/` F5 (R7) — sub-tasks anidados: el handler de
 * un task standalone recibe los mismos invokers que un workflow
 * (`tasks.<slug>(taskId, { input })` e `inlineTask(taskId, { task })`), con
 * ids de invocación estables, persistencia en `job.taskStatus` y reanudación
 * tras fallo del padre (los sub-tasks `complete` devuelven cache).
 * `jobs.addParentToTaskLog: true` añade entries de log con `parentTaskSlug`.
 */

type TaskInvoker = (taskId: string, args: { input: Record<string, unknown> }) => Promise<{ output: unknown }>;
type Invokers = Record<string, TaskInvoker>;
type InlineInvoker = (
	taskId: string,
	args: { task: () => { output: unknown } },
) => Promise<{ output: unknown }>;

function instance(db: MemoryDatabase, jobs: JobsConfig): FlexiCms {
	const config: FlexiCmsConfig = {
		name: 'jobs-subtasks-test',
		db,
		collections: [{ slug: 'posts', fields: [{ name: 'title', type: 'text' }] }],
		jobs,
	};
	return createFlexicms(config);
}

function asInvokers(tasks: unknown): Invokers {
	return tasks as Invokers;
}

function asInline(inlineTask: unknown): InlineInvoker {
	return inlineTask as InlineInvoker;
}

type StatusNode = { input: unknown; output: unknown; complete: boolean; totalTried: number };
type StatusMap = Record<string, Record<string, StatusNode>>;

async function jobIdOf(db: MemoryDatabase): Promise<string | number> {
	const rows = (await db.list(JOBS_TABLE)) as Array<{ id: string | number }>;
	return rows[0].id;
}

async function statusOf(db: MemoryDatabase, id: string | number): Promise<StatusMap> {
	const stored = (await db.get(JOBS_TABLE, id)) as { taskStatus: StatusMap };
	return stored.taskStatus;
}

describe('tasks F5 — sub-tasks anidados en un handler de task (R7)', () => {
	it('sub-task registrado ejecuta y persiste; inline bajo taskStatus.inline; main output en taskStatus[slug].main', async () => {
		const db = new MemoryDatabase();
		const order: string[] = [];
		const jobs: JobsConfig = {
			tasks: [
				{
					slug: 'parent',
					inputSchema: [{ name: 'seed', type: 'text', required: true }],
					handler: async ({ input, tasks, inlineTask }) => {
						const invokers = asInvokers(tasks);
						const inline = asInline(inlineTask);
						await inline('warmup', {
							task: () => {
								order.push('inline');
								return { output: { ready: true } };
							},
						});
						const sub = await invokers['child']('s1', { input: { seed: String(input.seed) } });
						order.push('parent');
						return { output: { child: sub.output } };
					},
				},
				{
					slug: 'child',
					inputSchema: [{ name: 'seed', type: 'text', required: true }],
					handler: ({ input }) => {
						order.push('child');
						return { output: { value: `child:${String(input.seed)}` } };
					},
				},
			],
		};
		const flexicms = instance(db, jobs);
		const job = await flexicms.jobs.queue({ task: 'parent', input: { seed: 's1' } });
		const { results } = await flexicms.jobs.run({});
		expect(results[0]).toMatchObject({ id: job.id, status: 'succeeded' });
		expect(order).toEqual(['inline', 'child', 'parent']);

		const status = await statusOf(db, job.id);
		expect(status.child.s1).toMatchObject({ complete: true, output: { value: 'child:s1' }, totalTried: 1 });
		expect(status.inline.warmup).toMatchObject({ complete: true, output: { ready: true } });
		expect(status.parent.main).toMatchObject({
			complete: true,
			output: { child: { value: 'child:s1' } },
			totalTried: 1,
		});
	});

	it('restauración tras fallo del padre: sub-tasks complete devuelven cache sin re-ejecutar lógica', async () => {
		const db = new MemoryDatabase();
		const sideEffects: string[] = [];
		let failParent = true;
		const jobs: JobsConfig = {
			tasks: [
				{
					slug: 'parent',
					inputSchema: [],
					retries: 1,
					handler: async ({ tasks }) => {
						const invokers = asInvokers(tasks);
						await invokers['step-a']('a1', { input: {} });
						if (failParent) throw new Error('parent boom');
						await invokers['step-b']('b1', { input: {} });
						return { output: {} };
					},
				},
				{
					slug: 'step-a',
					inputSchema: [],
					handler: () => {
						sideEffects.push('a');
						return { output: { ok: true } };
					},
				},
				{
					slug: 'step-b',
					inputSchema: [],
					handler: () => {
						sideEffects.push('b');
						return { output: { ok: true } };
					},
				},
			],
		};
		const flexicms = instance(db, jobs);
		const job = await flexicms.jobs.queue({ task: 'parent', input: {} });

		// Primera corrida: step-a completa, el padre falla → reintento del job.
		const first = await flexicms.jobs.run({});
		expect(first.results[0]).toMatchObject({ status: 'failed', error: 'parent boom' });

		// Segunda corrida: el handler del padre re-corre; step-a está
		// `complete` y devuelve cache — sin repetir efectos (R7: id estable).
		failParent = false;
		const second = await flexicms.jobs.run({});
		expect(second.results[0]).toMatchObject({ status: 'succeeded' });
		expect(sideEffects).toEqual(['a', 'b']);

		const status = await statusOf(db, job.id);
		expect(status['step-a'].a1).toMatchObject({ complete: true, totalTried: 1 });
		expect(status['step-b'].b1).toMatchObject({ complete: true, totalTried: 1 });
		expect(status.parent.main).toMatchObject({ complete: true });
	});

	it('input inválido de un sub-task falla el intento del padre sin ejecutar el sub-task', async () => {
		const db = new MemoryDatabase();
		let childRuns = 0;
		const jobs: JobsConfig = {
			tasks: [
				{
					slug: 'parent',
					inputSchema: [],
					handler: async ({ tasks }) => {
						await asInvokers(tasks)['child']('c1', { input: { notSeed: true } });
						return { output: {} };
					},
				},
				{
					slug: 'child',
					inputSchema: [{ name: 'seed', type: 'text', required: true }],
					handler: () => {
						childRuns += 1;
						return { output: {} };
					},
				},
			],
		};
		const flexicms = instance(db, jobs);
		await flexicms.jobs.queue({ task: 'parent', input: {} });
		const { results } = await flexicms.jobs.run({});
		expect(results[0]).toMatchObject({ status: 'failed' });
		expect(String(results[0].error)).toMatch(/input inválido para 'child'/);
		expect(childRuns).toBe(0);
	});

	it('addParentToTaskLog: true añade entries de log con parentTaskSlug; default false no añade', async () => {
		const buildJobs = (): JobsConfig => ({
			tasks: [
				{
					slug: 'parent',
					inputSchema: [],
					handler: async ({ tasks, inlineTask }) => {
						const invokers = asInvokers(tasks);
						await asInline(inlineTask)('warmup', { task: () => ({ output: {} }) });
						await invokers['child']('c1', { input: {} });
						return { output: {} };
					},
				},
				{ slug: 'child', inputSchema: [], handler: () => ({ output: {} }) },
			],
		});

		const withFlag = new MemoryDatabase();
		const flexicmsFlagged = instance(withFlag, { ...buildJobs(), addParentToTaskLog: true });
		await flexicmsFlagged.jobs.queue({ task: 'parent', input: {} });
		await flexicmsFlagged.jobs.run({});
		const storedFlagged = (await withFlag.get(JOBS_TABLE, await jobIdOf(withFlag))) as {
			log: Array<Record<string, unknown>>;
		};
		const parentEntries = storedFlagged.log.filter((entry) => entry.parentTaskSlug === 'parent');
		expect(parentEntries).toHaveLength(2);
		expect(parentEntries.map((entry) => String(entry.message))).toEqual([
			'inline task (warmup) completado',
			"task 'child' (c1) completado",
		]);

		const withoutFlag = new MemoryDatabase();
		const flexicmsPlain = instance(withoutFlag, buildJobs());
		await flexicmsPlain.jobs.queue({ task: 'parent', input: {} });
		await flexicmsPlain.jobs.run({});
		const storedPlain = (await withoutFlag.get(JOBS_TABLE, await jobIdOf(withoutFlag))) as {
			log: Array<Record<string, unknown>>;
		};
		expect(storedPlain.log.filter((entry) => 'parentTaskSlug' in entry)).toHaveLength(0);
	});

	it('sub-tasks de sub-tasks: el invoker baja a handlers anidados (motor compartido)', async () => {
		const db = new MemoryDatabase();
		const depth: string[] = [];
		const jobs: JobsConfig = {
			tasks: [
				{
					slug: 'top',
					inputSchema: [],
					handler: async ({ tasks }) => {
						depth.push('top');
						await asInvokers(tasks)['middle']('m1', { input: {} });
						return { output: {} };
					},
				},
				{
					slug: 'middle',
					inputSchema: [],
					handler: async ({ tasks }) => {
						depth.push('middle');
						await asInvokers(tasks)['leaf']('l1', { input: {} });
						return { output: {} };
					},
				},
				{
					slug: 'leaf',
					inputSchema: [],
					handler: () => {
						depth.push('leaf');
						return { output: { ok: true } };
					},
				},
			],
		};
		const flexicms = instance(db, jobs);
		await flexicms.jobs.queue({ task: 'top', input: {} });
		const { results } = await flexicms.jobs.run({});
		expect(results[0].status).toBe('succeeded');
		expect(depth).toEqual(['top', 'middle', 'leaf']);
		const status = await statusOf(db, await jobIdOf(db));
		expect(status.leaf.l1).toMatchObject({ complete: true });
	});

	it('cancelación externa entre sub-tasks de un task: los posteriores no corren', async () => {
		const db = new MemoryDatabase();
		const ran: string[] = [];
		const jobs: JobsConfig = {
			tasks: [
				{
					slug: 'parent',
					inputSchema: [],
					handler: async ({ tasks, req }) => {
						const invokers = asInvokers(tasks);
						await invokers['first']('f1', { input: {} });
						// Cancela el job en curso desde dentro (flexicms.jobs.cancelByID).
						const flexicms = (req as { flexicms: FlexiCms }).flexicms;
						await flexicms.jobs.cancelByID({ id: await jobIdOf(db) });
						await invokers['second']('s1', { input: {} });
						return { output: {} };
					},
				},
				{
					slug: 'first',
					inputSchema: [],
					handler: () => {
						ran.push('first');
						return { output: {} };
					},
				},
				{
					slug: 'second',
					inputSchema: [],
					handler: () => {
						ran.push('second');
						return { output: {} };
					},
				},
			],
		};
		const flexicms = instance(db, jobs);
		await flexicms.jobs.queue({ task: 'parent', input: {} });
		const { results } = await flexicms.jobs.run({});
		expect(results[0].status).toBe('skipped');
		expect(ran).toEqual(['first']);
		const stored = (await db.get(JOBS_TABLE, await jobIdOf(db))) as Record<string, unknown>;
		expect(stored.cancelledAt).toBeTruthy();
		expect(stored.completedAt).toBeFalsy();
	});

	it('invocar un sub-task inexistente desde un handler de task falla con error descriptivo', async () => {
		const db = new MemoryDatabase();
		const jobs: JobsConfig = {
			tasks: [
				{
					slug: 'parent',
					inputSchema: [],
					handler: async ({ tasks }) => {
						await asInvokers(tasks)['ghost']('g1', { input: {} });
						return { output: {} };
					},
				},
			],
		};
		const flexicms = instance(db, jobs);
		await flexicms.jobs.queue({ task: 'parent', input: {} });
		const { results } = await flexicms.jobs.run({});
		expect(results[0]).toMatchObject({ status: 'failed' });
		expect(String(results[0].error)).toMatch(/no existe en jobs\.tasks/);
	});

	it('workflows F1 runtime parity: el motor compartido mantiene la reanudación de workflows', async () => {
		const db = new MemoryDatabase();
		const sideEffects: string[] = [];
		let fail = true;
		const jobs: JobsConfig = {
			workflows: [{ slug: 'flow', inputSchema: [], retries: 1, handler: () => {} } as WorkflowConfig],
			tasks: [
				{
					slug: 'a',
					inputSchema: [],
					handler: () => {
						sideEffects.push('a');
						return { output: {} };
					},
				},
				{
					slug: 'b',
					inputSchema: [],
					handler: () => {
						sideEffects.push('b');
						if (fail) throw new Error('b boom');
						return { output: {} };
					},
				},
			],
		};
		(jobs.workflows as WorkflowConfig[])[0].handler = async ({ tasks }) => {
			const invokers = asInvokers(tasks);
			await invokers['a']('a1', { input: {} });
			await invokers['b']('b1', { input: {} });
		};
		const flexicms = instance(db, jobs);
		await flexicms.jobs.queue({ workflow: 'flow', input: {} });
		await flexicms.jobs.run({});
		fail = false;
		const second = await flexicms.jobs.run({});
		expect(second.results[0].status).toBe('succeeded');
		expect(sideEffects).toEqual(['a', 'b', 'b']);
	});
});
