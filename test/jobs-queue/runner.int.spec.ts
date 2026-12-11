import { describe, expect, it } from 'vitest';
import { createFlexicms } from '@flexicms/core/local-api';
import { defineTask } from '@flexicms/core/jobs/define';
import { JOBS_TABLE } from '@flexicms/core/jobs/table';
import type { JobLogEntry } from '@flexicms/core/jobs/types';
import { JobCancelledError } from '@flexicms/core/flexi/types';
import type { FlexiCms } from '@flexicms/core/local-api';
import type { FlexiCmsConfig as Config, FlexiCmsRequest, JobsConfig, TaskConfig, WorkflowConfig } from '@flexicms/core/flexi/types';
import { MemoryDatabase } from '../__helpers/memory-db';

/**
 * spec `specs/jobs-queue/queues/` F1 (R4) — runner core `flexicms.jobs.run`/
 * `runByID`: query de recogida (`processing: false`, `waitUntil` nulo o
 * pasado, `processingOrder`, `limit`), reintentos del motor (tasks/spec R5),
 * `JobCancelledError` (tasks/spec R6), `onFail`/`onSuccess`,
 * `deleteJobOnComplete` (jobs/spec R3) y exclusión por `concurrencyKey`
 * (workflows/spec R7). La cancelación entre tasks y el invoker runtime de
 * workflows se cubren en `workflows.spec.ts`.
 */

function instance(db: MemoryDatabase, jobs?: JobsConfig): FlexiCms {
	const config: Config = {
		name: 'jobs-runner-test',
		db,
		collections: [{ slug: 'posts', fields: [{ name: 'title', type: 'text' }] }],
		...(jobs === undefined ? {} : { jobs }),
	};
	return createFlexicms(config);
}

/** Task que registra cada ejecución en `calls` y devuelve `{ output: { ok } }`. */
function recorderTask(slug: string, calls: string[], extra: Partial<TaskConfig> = {}): TaskConfig {
	return {
		slug,
		inputSchema: [{ name: 'name', type: 'text' }],
		handler: ({ input }) => {
			calls.push(String((input as Record<string, unknown>).name));
			return { output: { ok: true } };
		},
		...extra,
	};
}

/** Fuerza `createdAt` distintos para poder assertar el orden del lote. */
async function setCreatedAt(db: MemoryDatabase, id: string | number, iso: string): Promise<void> {
	await db.update(JOBS_TABLE, id, { createdAt: new Date(iso) });
}

describe('flexicms.jobs.run — recogida y ejecución (queues F1, R4)', () => {
	it('ejecuta un task job: completedAt, taskStatus.main.output, totalTried 1', async () => {
		const db = new MemoryDatabase();
		const calls: string[] = [];
		const flexicms = instance(db, { tasks: [recorderTask('greet', calls)] });
		const job = await flexicms.jobs.queue({ task: 'greet', input: { name: 'Hola' } });

		const { results } = await flexicms.jobs.run({});
		expect(results).toEqual([{ id: job.id, status: 'succeeded' }]);
		expect(calls).toEqual(['Hola']);
		const stored = (await db.get(JOBS_TABLE, job.id)) as Record<string, unknown>;
		expect(stored).toMatchObject({ processing: false, hasError: false, totalTried: 1 });
		expect(stored.completedAt).toBeDefined();
		expect((stored.taskStatus as Record<string, unknown>)['greet']).toMatchObject({
			main: { complete: true, output: { ok: true } },
		});
	});

	it('el handler recibe req.flexicms (tasks/spec R2)', async () => {
		const db = new MemoryDatabase();
		let seen: FlexiCmsRequest | undefined;
		const flexicms = instance(db, {
			tasks: [{
				slug: 'probe',
				inputSchema: [],
				handler: ({ req }) => {
					seen = req as FlexiCmsRequest;
					return { output: {} };
				},
			}],
		});
		await flexicms.jobs.queue({ task: 'probe', input: {} });
		await flexicms.jobs.run({});
		expect(seen?.flexicms).toBeDefined();
		expect(seen?.flexicms?.config).toBeDefined();
	});

	it('orden default FIFO por createdAt', async () => {
		const db = new MemoryDatabase();
		const calls: string[] = [];
		const flexicms = instance(db, { tasks: [recorderTask('greet', calls)] });
		const first = await flexicms.jobs.queue({ task: 'greet', input: { name: 'first' } });
		const second = await flexicms.jobs.queue({ task: 'greet', input: { name: 'second' } });
		const third = await flexicms.jobs.queue({ task: 'greet', input: { name: 'third' } });
		await setCreatedAt(db, first.id, '2026-01-01T00:00:01.000Z');
		await setCreatedAt(db, second.id, '2026-01-01T00:00:02.000Z');
		await setCreatedAt(db, third.id, '2026-01-01T00:00:03.000Z');

		await flexicms.jobs.run({});
		expect(calls).toEqual(['first', 'second', 'third']);
	});

	it('processingOrder string "-createdAt" invierte a LIFO', async () => {
		const db = new MemoryDatabase();
		const calls: string[] = [];
		const flexicms = instance(db, { processingOrder: '-createdAt', tasks: [recorderTask('greet', calls)] });
		const first = await flexicms.jobs.queue({ task: 'greet', input: { name: 'first' } });
		const second = await flexicms.jobs.queue({ task: 'greet', input: { name: 'second' } });
		await setCreatedAt(db, first.id, '2026-01-01T00:00:01.000Z');
		await setCreatedAt(db, second.id, '2026-01-01T00:00:02.000Z');

		await flexicms.jobs.run({});
		expect(calls).toEqual(['second', 'first']);
	});

	it('run({ processingOrder }) override puntual: gana sobre la config (LIFO puntual)', async () => {
		const db = new MemoryDatabase();
		const calls: string[] = [];
		// Config FIFO (default) pero el caller pide LIFO para este lote.
		const flexicms = instance(db, { tasks: [recorderTask('greet', calls)] });
		const first = await flexicms.jobs.queue({ task: 'greet', input: { name: 'first' } });
		const second = await flexicms.jobs.queue({ task: 'greet', input: { name: 'second' } });
		await setCreatedAt(db, first.id, '2026-01-01T00:00:01.000Z');
		await setCreatedAt(db, second.id, '2026-01-01T00:00:02.000Z');

		await flexicms.jobs.run({ processingOrder: '-createdAt' });
		expect(calls).toEqual(['second', 'first']);

		// Sin override vuelve al FIFO de la config.
		calls.length = 0;
		const a = await flexicms.jobs.queue({ task: 'greet', input: { name: 'a' } });
		const b = await flexicms.jobs.queue({ task: 'greet', input: { name: 'b' } });
		await setCreatedAt(db, a.id, '2026-01-01T00:00:04.000Z');
		await setCreatedAt(db, b.id, '2026-01-01T00:00:05.000Z');
		await flexicms.jobs.run({});
		expect(calls).toEqual(['a', 'b']);
	});

	it('processingOrder por cola: { default, queues } y función ({ queue })', async () => {
		const calls: string[] = [];
		const task = recorderTask('greet', calls);
		// Por-cola: default FIFO, la cola 'lifo' invierte.
		const dbObj = new MemoryDatabase();
		const perQueue = instance(dbObj, {
			processingOrder: { default: 'createdAt', queues: { lifo: '-createdAt' } },
			tasks: [task],
		});
		const older = await perQueue.jobs.queue({ task: 'greet', input: { name: 'older' }, queue: 'lifo' });
		const newer = await perQueue.jobs.queue({ task: 'greet', input: { name: 'newer' }, queue: 'lifo' });
		await setCreatedAt(dbObj, older.id, '2026-01-01T00:00:01.000Z');
		await setCreatedAt(dbObj, newer.id, '2026-01-01T00:00:02.000Z');
		await perQueue.jobs.run({ queue: 'lifo' });
		expect(calls).toEqual(['newer', 'older']);

		// Función: LIFO para toda cola.
		calls.length = 0;
		const dbFn = new MemoryDatabase();
		const asFn = instance(dbFn, {
			processingOrder: ({ queue }) => (queue === 'special' ? '-createdAt' : 'createdAt'),
			tasks: [recorderTask('greet', calls)],
		});
		const a = await asFn.jobs.queue({ task: 'greet', input: { name: 'a' }, queue: 'special' });
		const b = await asFn.jobs.queue({ task: 'greet', input: { name: 'b' }, queue: 'special' });
		await setCreatedAt(dbFn, a.id, '2026-01-01T00:00:01.000Z');
		await setCreatedAt(dbFn, b.id, '2026-01-01T00:00:02.000Z');
		await asFn.jobs.run({ queue: 'special' });
		expect(calls).toEqual(['b', 'a']);
	});

	it('waitUntil futuro no se recoge; pasado sí (jobs/spec R3)', async () => {
		const db = new MemoryDatabase();
		const calls: string[] = [];
		const flexicms = instance(db, { tasks: [recorderTask('greet', calls)] });
		const future = await flexicms.jobs.queue({
			task: 'greet',
			input: { name: 'future' },
			waitUntil: new Date('2030-01-01T00:00:00.000Z'),
		});
		const past = await flexicms.jobs.queue({
			task: 'greet',
			input: { name: 'past' },
			waitUntil: new Date('2020-01-01T00:00:00.000Z'),
		});

		const { results } = await flexicms.jobs.run({});
		expect(results.map((r) => r.id)).toEqual([past.id]);
		expect((await db.get(JOBS_TABLE, future.id) as Record<string, unknown>).processing).toBe(false);
		expect(calls).toEqual(['past']);
	});

	it('limit recorta el lote; el resto queda para el siguiente run', async () => {
		const db = new MemoryDatabase();
		const calls: string[] = [];
		const flexicms = instance(db, { tasks: [recorderTask('greet', calls)] });
		for (const name of ['a', 'b', 'c']) {
			await flexicms.jobs.queue({ task: 'greet', input: { name } });
		}
		const first = await flexicms.jobs.run({ limit: 2 });
		expect(first.results).toHaveLength(2);
		const second = await flexicms.jobs.run({ limit: 2 });
		expect(second.results).toHaveLength(1);
		expect(calls).toHaveLength(3);
	});

	it('queue segmenta la recogida; allQueues la ignora (queues/spec R1)', async () => {
		const db = new MemoryDatabase();
		const calls: string[] = [];
		const flexicms = instance(db, { tasks: [recorderTask('greet', calls)] });
		await flexicms.jobs.queue({ task: 'greet', input: { name: 'main' } });
		await flexicms.jobs.queue({ task: 'greet', input: { name: 'reports' }, queue: 'reports' });

		const mainOnly = await flexicms.jobs.run({});
		expect(mainOnly.results).toHaveLength(1);
		const reportsOnly = await flexicms.jobs.run({ queue: 'reports' });
		expect(reportsOnly.results).toHaveLength(1);
		expect(calls).toEqual(['main', 'reports']);

		const none = await flexicms.jobs.run({});
		expect(none.results).toHaveLength(0);
	});

	it('where adicional filtra la recogida (misma sintaxis que find)', async () => {
		const db = new MemoryDatabase();
		const calls: string[] = [];
		const flexicms = instance(db, { tasks: [recorderTask('greet', calls)] });
		const skip = await flexicms.jobs.queue({ task: 'greet', input: { name: 'skip-me' } });
		await flexicms.jobs.queue({ task: 'greet', input: { name: 'run-me' } });

		const { results } = await flexicms.jobs.run({ where: { id: { not_equals: skip.id } } });
		expect(results).toHaveLength(1);
		expect(calls).toEqual(['run-me']);
	});

	it('runByID ejecuta un job concreto aunque su cola no sea la pedida y waitUntil sea futuro', async () => {
		const db = new MemoryDatabase();
		const calls: string[] = [];
		const flexicms = instance(db, { tasks: [recorderTask('greet', calls)] });
		const job = await flexicms.jobs.queue({
			task: 'greet',
			input: { name: 'direct' },
			queue: 'reports',
			waitUntil: new Date('2030-01-01T00:00:00.000Z'),
		});

		const result = await flexicms.jobs.runByID({ id: job.id });
		expect(result).toEqual({ id: job.id, status: 'succeeded' });
		expect(calls).toEqual(['direct']);
		// Un job finalizado se reporta como skipped, sin re-ejecutar.
		const again = await flexicms.jobs.runByID({ id: job.id });
		expect(again.status).toBe('skipped');
		expect(calls).toHaveLength(1);
	});

	it('runByID de un ID inexistente lanza 404', async () => {
		const db = new MemoryDatabase();
		const flexicms = instance(db, {});
		await expect(flexicms.jobs.runByID({ id: 'nope' })).rejects.toMatchObject({ status: 404 });
	});
});

describe('flexicms.jobs.run — reintentos y fallo (tasks/spec R4/R5)', () => {
	it('quedan reintentos: vuelve a la cola con totalTried+1 y error; agotados: hasError', async () => {
		const db = new MemoryDatabase();
		let attempts = 0;
		const flexicms = instance(db, {
			tasks: [{
				slug: 'flaky',
				inputSchema: [],
				retries: 1,
				handler: () => {
					attempts += 1;
					throw new Error('boom');
				},
			}],
		});
		const job = await flexicms.jobs.queue({ task: 'flaky', input: {} });

		const first = await flexicms.jobs.run({});
		expect(first.results[0]).toMatchObject({ status: 'failed', error: 'boom' });
		const afterFirst = (await db.get(JOBS_TABLE, job.id)) as Record<string, unknown>;
		expect(afterFirst).toMatchObject({ processing: false, hasError: false, totalTried: 1, error: 'boom' });
		expect((afterFirst.log as JobLogEntry[]).at(-1)).toMatchObject({ message: 'boom', state: 'error' });

		const second = await flexicms.jobs.run({});
		expect(second.results[0]).toMatchObject({ status: 'failed' });
		const afterSecond = await db.get(JOBS_TABLE, job.id);
		expect(afterSecond).toMatchObject({ hasError: true, totalTried: 2, error: 'boom' });
		expect(attempts).toBe(2);
		// Agotado: la siguiente corrida ya no lo recoge.
		const third = await flexicms.jobs.run({});
		expect(third.results).toHaveLength(0);
	});

	it('sin retries declarados no reintenta (budget 0)', async () => {
		const db = new MemoryDatabase();
		const flexicms = instance(db, {
			tasks: [{
				slug: 'strict',
				inputSchema: [],
				handler: () => {
					throw new Error('fatal');
				},
			}],
		});
		const job = await flexicms.jobs.queue({ task: 'strict', input: {} });
		await flexicms.jobs.run({});
		expect(await db.get(JOBS_TABLE, job.id)).toMatchObject({ hasError: true, totalTried: 1 });
	});

	it('onFail corre en el fallo; onSuccess en el éxito', async () => {
		const events: string[] = [];
		const make = (fail: boolean): FlexiCms => {
			const db = new MemoryDatabase();
			return instance(db, {
				tasks: [{
					slug: fail ? 'failing' : 'passing',
					inputSchema: [],
					onFail: ({ error }) => {
						events.push(`onFail:${(error as Error).message}`);
					},
					onSuccess: ({ output }) => {
						events.push(`onSuccess:${JSON.stringify(output)}`);
					},
					handler: () => {
						if (fail) throw new Error('boom');
						return { output: { done: true } };
					},
				}],
			});
		};
		const failing = make(true);
		await failing.jobs.queue({ task: 'failing', input: {} });
		await failing.jobs.run({});
		expect(events).toEqual(['onFail:boom']);

		events.length = 0;
		const passing = make(false);
		await passing.jobs.queue({ task: 'passing', input: {} });
		await passing.jobs.run({});
		expect(events).toEqual(['onSuccess:{"done":true}']);
	});

	it('JobCancelledError cancela sin reintentos ni onFail (tasks/spec R6)', async () => {
		const db = new MemoryDatabase();
		const events: string[] = [];
		const flexicms = instance(db, {
			tasks: [{
				slug: 'self-cancel',
				inputSchema: [],
				retries: 5,
				onFail: () => {
					events.push('onFail');
				},
				handler: () => {
					throw new JobCancelledError('Cancelado desde el handler');
				},
			}],
		});
		const job = await flexicms.jobs.queue({ task: 'self-cancel', input: {} });

		const { results } = await flexicms.jobs.run({});
		expect(results[0]).toMatchObject({ id: job.id, status: 'cancelled' });
		const stored = (await db.get(JOBS_TABLE, job.id)) as Record<string, unknown>;
		expect(stored).toMatchObject({ cancelledAt: expect.anything(), processing: false, hasError: false });
		expect((stored.log as JobLogEntry[]).at(-1)).toMatchObject({ message: 'Cancelado desde el handler', state: 'cancelled' });
		expect(events).toEqual([]);
		// Cancelado: no se vuelve a recoger.
		const again = await flexicms.jobs.run({});
		expect(again.results).toHaveLength(0);
	});
});

describe('flexicms.jobs.run — deleteJobOnComplete y concurrency (jobs R3 / workflows R7)', () => {
	it('deleteJobOnComplete true elimina el job al completar; false conserva historial', async () => {
		const dbDelete = new MemoryDatabase();
		const withDelete = instance(dbDelete, {
			deleteJobOnComplete: true,
			tasks: [recorderTask('greet', [])],
		});
		const job = await withDelete.jobs.queue({ task: 'greet', input: { name: 'x' } });
		await withDelete.jobs.run({});
		expect(await dbDelete.get(JOBS_TABLE, job.id)).toBeNull();

		const dbKeep = new MemoryDatabase();
		const withoutDelete = instance(dbKeep, {
			deleteJobOnComplete: false,
			tasks: [recorderTask('greet', [])],
		});
		const kept = await withoutDelete.jobs.queue({ task: 'greet', input: { name: 'x' } });
		await withoutDelete.jobs.run({});
		expect(await dbKeep.get(JOBS_TABLE, kept.id)).toMatchObject({ completedAt: expect.anything() });
	});

	it('deleteJobOnComplete función decide por job', async () => {
		const db = new MemoryDatabase();
		const seen: unknown[] = [];
		const flexicms = instance(db, {
			deleteJobOnComplete: ({ job }) => {
				seen.push(job);
				return (job as { input?: Record<string, unknown> }).input?.ephemeral === true;
			},
			tasks: [recorderTask('greet', [])],
		});
		const ephemeral = await flexicms.jobs.queue({ task: 'greet', input: { name: 'e', ephemeral: true } });
		const durable = await flexicms.jobs.queue({ task: 'greet', input: { name: 'd' } });
		await flexicms.jobs.run({});
		expect(await db.get(JOBS_TABLE, ephemeral.id)).toBeNull();
		expect(await db.get(JOBS_TABLE, durable.id)).toMatchObject({ completedAt: expect.anything() });
		expect(seen.length).toBeGreaterThan(0);
	});

	it('concurrencyKey: en un lote solo corre el primero por key; el resto skipped', async () => {
		const db = new MemoryDatabase();
		const calls: string[] = [];
		const flexicms = instance(db, {
			enableConcurrencyControl: true,
			tasks: [{
				slug: 'keyed',
				inputSchema: [{ name: 'tenant', type: 'text', required: true }],
				concurrency: { key: ({ input }) => String((input as Record<string, unknown>).tenant) },
				handler: ({ input }) => {
					calls.push(String((input as Record<string, unknown>).tenant));
					return { output: {} };
				},
			}],
		});
		const first = await flexicms.jobs.queue({ task: 'keyed', input: { tenant: 'acme' } });
		const second = await flexicms.jobs.queue({ task: 'keyed', input: { tenant: 'acme' } });
		const other = await flexicms.jobs.queue({ task: 'keyed', input: { tenant: 'globex' } });

		const { results } = await flexicms.jobs.run({});
		expect(results).toHaveLength(3);
		expect(results[0]).toMatchObject({ id: first.id, status: 'succeeded' });
		expect(results[1]).toMatchObject({ id: second.id, status: 'skipped' });
		expect(results[2]).toMatchObject({ id: other.id, status: 'succeeded' });
		expect(calls.sort()).toEqual(['acme', 'globex'].sort());
		// El excluido sigue pending para el siguiente run.
		expect((await db.get(JOBS_TABLE, second.id) as Record<string, unknown>).processing).toBe(false);
	});

	it('una key en curso excluye los pending con la misma key', async () => {
		const db = new MemoryDatabase();
		const calls: string[] = [];
		const flexicms = instance(db, {
			enableConcurrencyControl: true,
			tasks: [{
				slug: 'keyed',
				inputSchema: [{ name: 'tenant', type: 'text', required: true }],
				concurrency: { key: ({ input }) => String((input as Record<string, unknown>).tenant) },
				handler: ({ input }) => {
					calls.push(String((input as Record<string, unknown>).tenant));
					return { output: {} };
				},
			}],
		});
		const running = await flexicms.jobs.queue({ task: 'keyed', input: { tenant: 'acme' } });
		await db.update(JOBS_TABLE, running.id, { processing: true });
		await flexicms.jobs.queue({ task: 'keyed', input: { tenant: 'acme' } });

		const { results } = await flexicms.jobs.run({});
		expect(results).toHaveLength(1);
		expect(results[0]).toMatchObject({ status: 'skipped' });
		expect(calls).toEqual([]);
	});

	it('sin enableConcurrencyControl no hay exclusión', async () => {
		const db = new MemoryDatabase();
		const calls: string[] = [];
		const flexicms = instance(db, {
			enableConcurrencyControl: false,
			tasks: [{
				slug: 'keyed',
				inputSchema: [{ name: 'tenant', type: 'text', required: true }],
				concurrency: { key: ({ input }) => String((input as Record<string, unknown>).tenant) },
				handler: ({ input }) => {
					calls.push(String((input as Record<string, unknown>).tenant));
					return { output: {} };
				},
			}],
		});
		await flexicms.jobs.queue({ task: 'keyed', input: { tenant: 'acme' } });
		await flexicms.jobs.queue({ task: 'keyed', input: { tenant: 'acme' } });
		const { results } = await flexicms.jobs.run({});
		expect(results).toHaveLength(2);
		expect(results.every((r) => r.status === 'succeeded')).toBe(true);
		expect(calls).toHaveLength(2);
	});
});

describe('flexicms.jobs.run — access control (queues R5, jobs R4)', () => {
	const adminUser = { id: 'u1', roles: ['admin'] };

	it('overrideAccess: false anónimo deniega con 403 (default autenticado)', async () => {
		const db = new MemoryDatabase();
		const flexicms = instance(db, { tasks: [recorderTask('greet', [])] });
		await flexicms.jobs.queue({ task: 'greet', input: { name: 'x' } });
		await expect(flexicms.jobs.run({ req: { user: null }, overrideAccess: false })).rejects.toMatchObject({ status: 403 });
		await expect(flexicms.jobs.runByID({ id: 'x', overrideAccess: false })).rejects.toMatchObject({ status: 403 });
		// Nada se ejecutó ni se marcó.
		const stored = await db.list(JOBS_TABLE);
		expect(stored.every((row) => row.processing === false)).toBe(true);
	});

	it('jobs.access.run custom: false deniega; overrideAccess default no evalúa', async () => {
		const db = new MemoryDatabase();
		let called = 0;
		const flexicms = instance(db, {
			access: {
				run: ({ req }) => {
					called += 1;
					return Boolean((req.user as { roles?: string[] } | null)?.roles?.includes('admin'));
				},
			},
			tasks: [recorderTask('greet', [])],
		});
		await flexicms.jobs.queue({ task: 'greet', input: { name: 'x' } });
		await expect(
			flexicms.jobs.run({ req: { user: { id: 'u2', roles: ['editor'] } }, overrideAccess: false }),
		).rejects.toMatchObject({ status: 403 });
		expect(called).toBe(1);
		const okRun = await flexicms.jobs.run({ req: { user: adminUser }, overrideAccess: false });
		expect(okRun.results[0].status).toBe('succeeded');
		expect(called).toBe(2);
		// Default (true): el access fn no corre.
		await flexicms.jobs.queue({ task: 'greet', input: { name: 'y' } });
		await flexicms.jobs.run({});
		expect(called).toBe(2);
	});
});

/** Workflow con dos tasks encadenados; usado por la cancelación entre tasks. */
function twoStepWorkflow(
	onFirstTask: () => Promise<void> | void,
	onSecondTask: () => void,
): { workflow: WorkflowConfig; tasks: TaskConfig[] } {
	const stepOne: TaskConfig = {
		slug: 'step-one',
		inputSchema: [],
		handler: async () => {
			await onFirstTask();
			return { output: { step: 1 } };
		},
	};
	const stepTwo: TaskConfig = {
		slug: 'step-two',
		inputSchema: [],
		handler: () => {
			onSecondTask();
			return { output: { step: 2 } };
		},
	};
	const workflow: WorkflowConfig = {
		slug: 'two-step',
		inputSchema: [{ name: 'docId', type: 'text', required: true }],
		handler: async ({ tasks }) => {
			const t = tasks as Record<
				string,
				(id: string, args: { input: Record<string, unknown> }) => Promise<{ output: unknown }>
			>;
			await t['step-one']('first', { input: {} });
			await t['step-two']('second', { input: {} });
		},
	};
	return { workflow, tasks: [stepOne, stepTwo] };
}

describe('flexicms.jobs.run — cancelación externa entre tasks (jobs/spec R6)', () => {
	it('cancelar un job running: el task actual termina, los posteriores no corren', async () => {
		const db = new MemoryDatabase();
		const secondRan: string[] = [];
		const flexicms = instance(db, ((): JobsConfig => {
			const { workflow, tasks } = twoStepWorkflow(
				// El primer task simula una cancelación externa llegando mientras
				// el task actual corre (`flexicms.jobs.cancelByID` desde fuera).
				async () => {},
				() => secondRan.push('ran'),
			);
			return { workflows: [workflow], tasks };
		})());
		const job = await flexicms.jobs.queue({ workflow: 'two-step', input: { docId: 'd1' } });

		// Cancelación externa entre tasks: el primer invoker ya corrió cuando se
		// marca la cancelación (hook del task), el segundo no debe ejecutarse.
		const stepOne = flexicms.config.jobs?.tasks?.find((t) => t.slug === 'step-one');
		const original = stepOne?.handler;
		if (stepOne && original) {
			stepOne.handler = async (args) => {
				const result = await original(args);
				await flexicms.jobs.cancelByID({ id: job.id });
				return result;
			};
		}

		const { results } = await flexicms.jobs.run({});
		expect(results[0]).toMatchObject({ id: job.id, status: 'skipped' });
		// El task actual terminó (no throw), el segundo no corrió.
		expect(secondRan).toEqual([]);
		const stored = await db.get(JOBS_TABLE, job.id);
		expect(stored).toMatchObject({ cancelledAt: expect.anything(), processing: false, completedAt: null });
	});
});
