import { describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { MongoClient } from 'mongodb';
import { postgresAdapter } from '@flexicms/db/postgres';
import { mongoAdapter } from '@flexicms/db/mongo';
import { createFlexicms } from '@flexicms/core/local-api';
import { JOBS_TABLE } from '@flexicms/core/jobs/table';
import type { FlexiCms } from '@flexicms/core/local-api';
import type {
	FlexiCmsConfig as Config,
	JobsConfig,
	TaskConfig,
} from '@flexicms/core/flexi/types';

/**
 * spec `specs/jobs-queue/queues/` F5 — verificación live del runner contra
 * motores reales: recogida FIFO + override puntual `processingOrder` en
 * `flexicms.jobs.run`, `waitUntil`, reintentos/`hasError`, cancelación con
 * `cancelledAt` excluida y lifecycle de `handleSchedules` (anti-duplicado).
 *
 * Postgres corre con `DATABASE_URL` (base desechable por test, patrón de
 * `test/transactions/`); Mongo es condicional (`MONGO_URI`, `dbName`
 * desechable, patrón de `test/mongodb-adapter/`). Sin las vars, ambos
 * bloques quedan en skip (paridad CI).
 */

const DATABASE_URL = process.env.DATABASE_URL;
const MONGO_URI = process.env.MONGO_URI;

function makeConfig(db: unknown, jobs: JobsConfig): Config {
	return {
		name: 'jobs-live-int-test',
		db,
		collections: [{ slug: 'posts', fields: [{ name: 'title', type: 'text' }] }],
		jobs,
	} as unknown as Config;
}

/** Task que registra cada ejecución en `calls` y falla si `fail` es true. */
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

function failingTask(slug: string, calls: string[], retries: number): TaskConfig {
	return {
		slug,
		retries,
		inputSchema: [{ name: 'name', type: 'text' }],
		handler: ({ input }) => {
			calls.push(String((input as Record<string, unknown>).name));
			throw new Error('live boom');
		},
	};
}

/** Espera suficiente para que `createdAt` distinga dos jobs consecutivos. */
const tick = () => new Promise((resolve) => setTimeout(resolve, 25));

/**
 * Bloque de casos compartido por ambos motores: recibe una fábrica que monta
 * un `FlexiCms` fresco (con `ensureSchema` ya corrido) sobre la base
 * desechable y un `dispose` para el teardown.
 */
function liveCases(
	title: string,
	setup: (jobs: JobsConfig) => Promise<{ flexicms: FlexiCms; dispose: () => Promise<void> }>,
) {
	describe(title, () => {
		it('queue → run end-to-end: succeeded, completedAt, taskStatus y deleteJobOnComplete', async () => {
			const calls: string[] = [];
			const { flexicms, dispose } = await setup({
				tasks: [recorderTask('greet', calls)],
				deleteJobOnComplete: true,
			});
			try {
				const job = await flexicms.jobs.queue({ task: 'greet', input: { name: 'Hola' } });

				const { results } = await flexicms.jobs.run({});
				expect(results).toEqual([{ id: job.id, status: 'succeeded' }]);
				expect(calls).toEqual(['Hola']);
				// deleteJobOnComplete: el job desaparece de la tabla.
				expect(await flexicms.db.get(JOBS_TABLE, job.id)).toBeNull();
			} finally {
				await dispose();
			}
		});

		it("run({ processingOrder: '-createdAt' }) invierte a LIFO sobre el motor real", async () => {
			const calls: string[] = [];
			const { flexicms, dispose } = await setup({
				tasks: [recorderTask('greet', calls)],
			});
			try {
				await flexicms.jobs.queue({ task: 'greet', input: { name: 'first' } });
				await tick();
				await flexicms.jobs.queue({ task: 'greet', input: { name: 'second' } });

				await flexicms.jobs.run({ processingOrder: '-createdAt' });
				expect(calls).toEqual(['second', 'first']);
			} finally {
				await dispose();
			}
		});

		it('waitUntil futuro no se recoge; pasado sí (jobs/spec R3)', async () => {
			const calls: string[] = [];
			const { flexicms, dispose } = await setup({
				tasks: [recorderTask('greet', calls)],
			});
			try {
				const future = await flexicms.jobs.queue({
					task: 'greet',
					input: { name: 'future' },
					waitUntil: new Date(Date.now() + 60 * 60 * 1000),
				});
				const past = await flexicms.jobs.queue({
					task: 'greet',
					input: { name: 'past' },
					waitUntil: new Date(Date.now() - 1000),
				});

				const { results } = await flexicms.jobs.run({});
				expect(results).toEqual([{ id: past.id, status: 'succeeded' }]);
				expect(calls).toEqual(['past']);

				const stillPending = (await flexicms.db.get(JOBS_TABLE, future.id)) as Record<string, unknown>;
				// Mongo no persiste nulls (los claves ausentes llegan undefined).
				expect(stillPending.completedAt ?? null).toBeNull();
				expect(stillPending.processing).toBe(false);
			} finally {
				await dispose();
			}
		});

		it('reintentos sobre el motor: budget 1 reintenta y agota con hasError (tasks/spec R5)', async () => {
			const calls: string[] = [];
			const { flexicms, dispose } = await setup({
				tasks: [failingTask('boom', calls, 1)],
			});
			try {
				const job = await flexicms.jobs.queue({ task: 'boom', input: { name: 'x' } });

				const first = await flexicms.jobs.run({});
				expect(first.results[0]?.status).toBe('failed');
				const afterRetry = (await flexicms.db.get(JOBS_TABLE, job.id)) as Record<string, unknown>;
				expect(afterRetry.totalTried).toBe(1);
				expect(afterRetry.hasError).toBe(false);

				const second = await flexicms.jobs.run({});
				expect(second.results[0]?.status).toBe('failed');
				const exhausted = (await flexicms.db.get(JOBS_TABLE, job.id)) as Record<string, unknown>;
				expect(exhausted.totalTried).toBe(2);
				expect(exhausted.hasError).toBe(true);
				expect(calls).toHaveLength(2);

				// Agotado: la tercera corrida no lo recoge.
				const third = await flexicms.jobs.run({});
				expect(third.results).toEqual([]);
			} finally {
				await dispose();
			}
		});

		it('cancelByID marca cancelledAt y el runner lo excluye (jobs/spec R6)', async () => {
			const calls: string[] = [];
			const { flexicms, dispose } = await setup({
				tasks: [recorderTask('greet', calls)],
			});
			try {
				const job = await flexicms.jobs.queue({ task: 'greet', input: { name: 'later' } });
				await flexicms.jobs.cancelByID({ id: job.id });

				const cancelled = (await flexicms.db.get(JOBS_TABLE, job.id)) as Record<string, unknown>;
				expect(cancelled.cancelledAt).toBeDefined();

				const { results } = await flexicms.jobs.run({});
				expect(results).toEqual([]);
				expect(calls).toEqual([]);
			} finally {
				await dispose();
			}
		});

		it('handleSchedules encola el vencido y la segunda pasada salta por anti-duplicado (schedules F2)', async () => {
			const calls: string[] = [];
			const { flexicms, dispose } = await setup({
				tasks: [
					recorderTask('greet', calls),
					{
						...recorderTask('nightly', calls),
						schedule: [{ cron: '* * * * * *', queue: 'live' }], // cada segundo: vencido ya
					},
				],
			});
			try {
				const first = await flexicms.jobs.handleSchedules({ queue: 'live' });
				expect(first.results).toHaveLength(1);
				expect(first.results[0]?.status).toBe('scheduled');
				expect(first.results[0]?.jobId).toBeDefined();

				// Segunda pasada inmediata: idempotencia por ventana — la
				// ocurrencia ya está marcada en `flexicms_jobs_stats` (not-due) o
				// el anti-duplicado ve el job pendiente (duplicate). En ambos
				// casos no se encola un segundo job.
				const second = await flexicms.jobs.handleSchedules({ queue: 'live' });
				expect(second.results).toHaveLength(1);
				expect(second.results[0]?.status).toBe('skipped');
				expect(['not-due', 'duplicate']).toContain(second.results[0]?.reason);

				const queued = await flexicms.db.list(JOBS_TABLE, {
					where: { taskSlug: { equals: 'nightly' } },
				});
				expect(queued).toHaveLength(1);
			} finally {
				await dispose();
			}
		});
	});
}

describe.skipIf(!DATABASE_URL)('jobs-queue live — PostgreSQL (runner + schedules, condicional)', () => {
	liveCases(
		'PostgreSQL',
		async (jobs) => {
			const admin = new Pool({ connectionString: DATABASE_URL });
			const dbName = `flexicms_jobs_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
			const base = new URL(DATABASE_URL as string);
			base.pathname = `/${dbName}`;
			await admin.query(`CREATE DATABASE "${dbName}"`);
			const adapter = postgresAdapter({
				pool: { connectionString: base.toString(), max: 2, idleTimeoutMillis: 300, allowExitOnIdle: true },
			});
			const flexicms = createFlexicms(makeConfig(adapter, jobs));
			// ensureSchema (tabla `flexicms_jobs` + stats) antes de operar.
			await flexicms.jobs.run({});
			return {
				flexicms,
				dispose: async () => {
					// Margen de idle: el pool del adapter cierra antes del DROP.
					await new Promise((resolve) => setTimeout(resolve, 400));
					await admin.query(`DROP DATABASE "${dbName}"`);
					await admin.end();
				},
			};
		},
	);
});

describe.skipIf(!MONGO_URI)('jobs-queue live — MongoDB (runner + schedules, condicional)', () => {
	liveCases(
		'MongoDB',
		async (jobs) => {
			// Timeout de selección corto: sin servidor, `connect()` rechaza en ~5s
			// en vez de los 30s por defecto (la suite parece "colgada" con Mongo caído).
			const client = new MongoClient(MONGO_URI as string, { serverSelectionTimeoutMS: 5_000 });
			const dbName = `flexicms_jobs_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
			try {
				await client.connect();
			} catch (error) {
				// Sin close() los monitors de topología quedan vivos en el worker.
				await client.close().catch(() => undefined);
				throw error;
			}
			await client.db(dbName).dropDatabase();
			const adapter = mongoAdapter({ client, dbName });
			const flexicms = createFlexicms(makeConfig(adapter, jobs));
			// ensureSchema (colecciones internas + registro de nombres) antes de operar.
			await flexicms.jobs.run({});
			return {
				flexicms,
				dispose: async () => {
					await client.db(dbName).dropDatabase();
					await client.close();
				},
			};
		},
	);
});
