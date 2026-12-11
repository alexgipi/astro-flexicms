import { describe, expect, it } from 'vitest';
import { createFlexicms, getFlexicms } from '@flexicms/core/local-api';
import { defineTask } from '@flexicms/core/jobs/define';
import { JOBS_TABLE } from '@flexicms/core/jobs/table';
import type { JobDoc } from '@flexicms/core/jobs/types';
import type { FlexiCms } from '@flexicms/core/local-api';
import type { FlexiCmsRequest, FlexiCmsConfig, JobsConfig, WorkflowConfig } from '@flexicms/core/flexi/types';
import { MemoryDatabase } from '../__helpers/memory-db';

/**
 * spec `specs/jobs-queue/jobs/` F2 (R2/R3/R8) — `flexicms.jobs.queue()`
 * montado en `createFlexicms`: valida el target y su input (D3/D4), persiste
 * en `flexicms_jobs` con `processing: false`, respeta `waitUntil`/`log`/
 * `queue` default, y computa `concurrencyKey` con `supersedes` (workflows R7).
 * F3 (R4): `jobs.access.queue` se evalúa solo con `overrideAccess: false`,
 * con default usuario autenticado; el CRUD genérico sobre `flexicms_jobs`
 * no resuelve (desaconsejado). F4 (R6): `cancel`/`cancelByID` marcan el job
 * con `cancelledAt` + log (encolado no se ejecuta; en curso aborta entre
 * tasks en el runner) con `jobs.access.cancel` vía `overrideAccess: false`.
 */

const sayHello = defineTask({
	slug: 'say-hello',
	inputSchema: [
		{ name: 'title', type: 'text', required: true },
		{ name: 'count', type: 'number' },
	],
	handler: ({ input }) => ({ output: { ok: input.title } }),
});

const keyedTask = defineTask({
	slug: 'keyed-task',
	inputSchema: [{ name: 'tenant', type: 'text', required: true }],
	concurrency: {
		key: ({ input }) => String((input as Record<string, unknown>).tenant),
		supersedes: true,
	},
	handler: () => ({ output: {} }),
});

const nightlyWorkflow: WorkflowConfig = {
	slug: 'publish-flow',
	handler: () => {},
	inputSchema: [{ name: 'postId', type: 'text', required: true }],
	queue: 'nightly',
};

function config(db: MemoryDatabase, jobs?: JobsConfig): FlexiCmsConfig {
	return {
		name: 'jobs-queue-test',
		db,
		collections: [{ slug: 'posts', fields: [{ name: 'title', type: 'text' }] }],
		...(jobs === undefined ? {} : { jobs }),
	};
}

function instance(db: MemoryDatabase, jobs?: JobsConfig): FlexiCms {
	return createFlexicms(config(db, jobs));
}

const jobsConfig = (extra: JobsConfig = {}): JobsConfig => ({
	tasks: [sayHello, keyedTask],
	workflows: [nightlyWorkflow],
	...extra,
});

describe('flexicms.jobs.queue — R2 (jobs F2)', () => {
	it('encola un task: JobDoc con processing false, queue default y totalTried 0', async () => {
		const db = new MemoryDatabase();
		const flexicms = instance(db, jobsConfig());
		const job = await flexicms.jobs.queue({ task: 'say-hello', input: { title: 'Hola' } });
		expect(job.taskSlug).toBe('say-hello');
		expect(job.workflowSlug).toBeNull();
		expect(job.queue).toBe('default');
		expect(job.processing).toBe(false);
		expect(job.totalTried).toBe(0);
		expect(job.hasError).toBe(false);
		expect(job.input).toEqual({ title: 'Hola' });
		expect(job.id).toBeDefined();
		const stored = await db.get(JOBS_TABLE, job.id);
		expect(stored).toMatchObject({ taskSlug: 'say-hello', queue: 'default', processing: false });
	});

	it('encola un workflow con input validado contra su inputSchema', async () => {
		const db = new MemoryDatabase();
		const flexicms = instance(db, jobsConfig());
		const job = await flexicms.jobs.queue({ workflow: 'publish-flow', input: { postId: 'p1' } });
		expect(job.workflowSlug).toBe('publish-flow');
		expect(job.taskSlug).toBeNull();
		expect(job.input).toEqual({ postId: 'p1' });
		// workflows/spec R1: default de `queue` declarado por el workflow.
		expect(job.queue).toBe('nightly');
	});

	it('el queue explícito del caller gana sobre el default del workflow', async () => {
		const db = new MemoryDatabase();
		const flexicms = instance(db, jobsConfig());
		const job = await flexicms.jobs.queue({
			workflow: 'publish-flow',
			input: { postId: 'p1' },
			queue: 'urgent',
		});
		expect(job.queue).toBe('urgent');
	});

	it('exige exactamente una de las claves task/workflow', async () => {
		const db = new MemoryDatabase();
		const flexicms = instance(db, jobsConfig());
		await expect(flexicms.jobs.queue({ input: {} } as never)).rejects.toThrow(
			"se requiere exactamente una de las claves 'task' o 'workflow'",
		);
		await expect(
			flexicms.jobs.queue({ task: 'say-hello', workflow: 'publish-flow', input: {} } as never),
		).rejects.toThrow("se requiere exactamente una de las claves 'task' o 'workflow'");
	});

	it('rechaza un task/workflow inexistente sin crear el job', async () => {
		const db = new MemoryDatabase();
		const flexicms = instance(db, jobsConfig());
		await expect(flexicms.jobs.queue({ task: 'nope', input: {} })).rejects.toThrow(
			"no hay ningún task 'nope' definido en jobs.tasks",
		);
		await expect(flexicms.jobs.queue({ workflow: 'nope', input: {} })).rejects.toThrow(
			"no hay ningún workflow 'nope' definido en jobs.workflows",
		);
		expect(await db.count(JOBS_TABLE)).toBe(0);
	});

	it('valida el input contra inputSchema al encolar y no crea el job (D4)', async () => {
		const db = new MemoryDatabase();
		const flexicms = instance(db, jobsConfig());
		// required ausente
		await expect(flexicms.jobs.queue({ task: 'say-hello', input: {} })).rejects.toThrow(
			/jobs.queue: input inválido para 'say-hello'.*title/,
		);
		// tipo incorrecto: number recibe string no numérica
		await expect(
			flexicms.jobs.queue({ task: 'say-hello', input: { title: 'Hola', count: 'NaN!' } }),
		).rejects.toThrow(/count.*número/);
		expect(await db.count(JOBS_TABLE)).toBe(0);
	});

	it('persiste waitUntil y log (con createdAt rellenado) pasados al encolar', async () => {
		const db = new MemoryDatabase();
		const flexicms = instance(db, jobsConfig());
		const waitUntil = new Date('2030-01-01T00:00:00.000Z');
		const job = await flexicms.jobs.queue({
			task: 'say-hello',
			input: { title: 'Hola' },
			waitUntil,
			queue: 'nightly',
			log: [{ message: 'encolado por el test', state: 'info' }],
		});
		expect(job.waitUntil).toEqual(waitUntil);
		expect(job.queue).toBe('nightly');
		expect(job.log).toHaveLength(1);
		expect(job.log[0]).toMatchObject({ message: 'encolado por el test', state: 'info' });
		expect(typeof job.log[0].createdAt).toBe('string');
	});

	it('computa concurrencyKey solo con enableConcurrencyControl; sin él queda null', async () => {
		const db = new MemoryDatabase();
		const off = instance(db, jobsConfig({ enableConcurrencyControl: false }));
		const withoutFlag = await off.jobs.queue({ task: 'keyed-task', input: { tenant: 'acme' } });
		expect(withoutFlag.concurrencyKey).toBeNull();

		const dbOn = new MemoryDatabase();
		const on = instance(dbOn, jobsConfig({ enableConcurrencyControl: true }));
		const withFlag = await on.jobs.queue({ task: 'keyed-task', input: { tenant: 'acme' } });
		expect(withFlag.concurrencyKey).toBe('acme');
	});

	it('supersedes elimina pending con la misma key; running y completados se conservan (workflows R7)', async () => {
		const db = new MemoryDatabase();
		const flexicms = instance(db, jobsConfig({ enableConcurrencyControl: true }));
		const first = await flexicms.jobs.queue({ task: 'keyed-task', input: { tenant: 'acme' } });
		// Un job running con la misma key no debe tocarse.
		const running = await flexicms.jobs.queue({ task: 'keyed-task', input: { tenant: 'acme' } });
		await db.update(JOBS_TABLE, running.id, { processing: true });
		// Un job completado con la misma key conserva el historial.
		const completed = await flexicms.jobs.queue({ task: 'keyed-task', input: { tenant: 'acme' } });
		await db.update(JOBS_TABLE, completed.id, { completedAt: new Date() });

		const superseder = await flexicms.jobs.queue({ task: 'keyed-task', input: { tenant: 'acme' } });
		expect(superseder.concurrencyKey).toBe('acme');
		expect(await db.get(JOBS_TABLE, first.id)).toBeNull();
		expect(await db.get(JOBS_TABLE, running.id)).toMatchObject({ processing: true });
		expect(await db.get(JOBS_TABLE, completed.id)).toMatchObject({ completedAt: expect.anything() });
	});

	it('está disponible como getFlexicms().jobs (R8)', async () => {
		const db = new MemoryDatabase();
		const flexicms = getFlexicms({ config: config(db, jobsConfig()) });
		expect(getFlexicms().jobs).toBeDefined();
		const job: JobDoc = await getFlexicms().jobs.queue({ task: 'say-hello', input: { title: 'Singleton' } });
		expect(job.taskSlug).toBe('say-hello');
	});

	it('está disponible como req.flexicms.jobs desde hooks de colección (R8, patrón buildHookRequest)', async () => {
		const db = new MemoryDatabase();
		const cfg = config(db, jobsConfig());
		cfg.collections = [
			{
				slug: 'posts',
				fields: [{ name: 'title', type: 'text' }],
				hooks: {
					afterChange: [
						async ({ req, result }) => {
							void result;
							await req?.flexicms?.jobs.queue({ task: 'say-hello', input: { title: 'from-hook' } });
						},
					],
				},
			},
		];
		const flexicms = createFlexicms(cfg);
		await flexicms.create({ collection: 'posts', data: { title: 'Dispara el hook' } });
		const jobs = await db.list(JOBS_TABLE);
		expect(jobs).toHaveLength(1);
		expect(jobs[0]).toMatchObject({ taskSlug: 'say-hello', input: { title: 'from-hook' }, processing: false });
	});
});

describe('flexicms.jobs.queue — access control (R4, jobs F3)', () => {
	const adminUser = { id: 'u1', roles: ['admin'] };

	it('overrideAccess: false con user autenticado pasa el default', async () => {
		const db = new MemoryDatabase();
		const flexicms = instance(db, jobsConfig());
		const job = await flexicms.jobs.queue({
			task: 'say-hello',
			input: { title: 'Hola' },
			req: { user: adminUser },
			overrideAccess: false,
		});
		expect(job.taskSlug).toBe('say-hello');
	});

	it('overrideAccess: false anónimo deniega con 403 (default autenticado)', async () => {
		const db = new MemoryDatabase();
		const flexicms = instance(db, jobsConfig());
		await expect(
			flexicms.jobs.queue({ task: 'say-hello', input: { title: 'Hola' }, req: { user: null }, overrideAccess: false }),
		).rejects.toMatchObject({ status: 403 });
		await expect(
			flexicms.jobs.queue({ task: 'say-hello', input: { title: 'Hola' }, overrideAccess: false }),
		).rejects.toMatchObject({ status: 403 });
		// Deniega antes de crear nada.
		expect(await db.count(JOBS_TABLE)).toBe(0);
	});

	it('jobs.access.queue custom: evalúa req.user y req.flexicms; false deniega', async () => {
		const db = new MemoryDatabase();
		let seenReq: FlexiCmsRequest | undefined;
		const flexicms = instance(db, jobsConfig({
			access: {
				queue: ({ req }) => {
					seenReq = req;
					return Boolean(req.user && (req.user as { roles?: string[] }).roles?.includes('admin'));
				},
			},
		}));
		// Admin pasa.
		const job = await flexicms.jobs.queue({
			task: 'say-hello',
			input: { title: 'Hola' },
			req: { user: adminUser },
			overrideAccess: false,
		});
		expect(job.taskSlug).toBe('say-hello');
		expect(seenReq?.user).toEqual(adminUser);
		expect(seenReq?.flexicms).toBeDefined();
		expect(seenReq?.config).toBeDefined();
		// No-admin deniega aunque esté autenticado.
		await expect(
			flexicms.jobs.queue({
				task: 'say-hello',
				input: { title: 'Hola' },
				req: { user: { id: 'u2', roles: ['editor'] } },
				overrideAccess: false,
			}),
		).rejects.toMatchObject({ status: 403 });
		expect(await db.count(JOBS_TABLE)).toBe(1);
	});

	it('jobs.access.queue async se espera; req sintético expone flexicms.jobs', async () => {
		const db = new MemoryDatabase();
		const flexicms = instance(db, jobsConfig({
			access: {
				queue: async ({ req }) => typeof req.flexicms?.jobs?.queue === 'function',
			},
		}));
		const job = await flexicms.jobs.queue({
			task: 'say-hello',
			input: { title: 'Hola' },
			req: { user: adminUser },
			overrideAccess: false,
		});
		expect(job.taskSlug).toBe('say-hello');
	});

	it('overrideAccess default (true) no evalúa jobs.access.queue', async () => {
		const db = new MemoryDatabase();
		let called = 0;
		const flexicms = instance(db, jobsConfig({
			access: {
				queue: () => {
					called += 1;
					return false;
				},
			},
		}));
		// Sin overrideAccess y sin user: el access fn no corre y el job se crea.
		const job = await flexicms.jobs.queue({ task: 'say-hello', input: { title: 'Hola' } });
		expect(job.taskSlug).toBe('say-hello');
		expect(called).toBe(0);
	});

	it('el CRUD genérico sobre flexicms_jobs no resuelve (desaconsejado, R4)', async () => {
		const db = new MemoryDatabase();
		const flexicms = instance(db, jobsConfig());
		// La tabla interna no está en config.collections: la Local API genérica
		// no la resuelve (no hay acceso genérico ni jobs.access.* que correr).
		await expect(
			flexicms.create({ collection: JOBS_TABLE, data: {} }),
		).rejects.toMatchObject({ status: 404 });
		await expect(
			flexicms.find({ collection: JOBS_TABLE }),
		).rejects.toMatchObject({ status: 404 });
		// El encolado sigue operando con la tabla vía flexicms.jobs.
		const job = await flexicms.jobs.queue({ task: 'say-hello', input: { title: 'Hola' } });
		expect(await db.count(JOBS_TABLE)).toBe(1);
		void job;
	});
});

describe('flexicms.jobs.cancel/cancelByID — R6 (jobs F4)', () => {
	const adminUser = { id: 'u1', roles: ['admin'] };

	it('cancelByID marca un job encolado: cancelledAt + log, processing false', async () => {
		const db = new MemoryDatabase();
		const flexicms = instance(db, jobsConfig());
		const job = await flexicms.jobs.queue({ task: 'say-hello', input: { title: 'Hola' } });
		const cancelled = await flexicms.jobs.cancelByID({ id: job.id });
		expect(cancelled.cancelledAt).toBeDefined();
		expect(cancelled.processing).toBe(false);
		expect(cancelled.completedAt).toBeNull();
		expect(cancelled.hasError).toBe(false);
		expect(cancelled.log.at(-1)).toMatchObject({ state: 'cancelled' });
		const stored = await db.get(JOBS_TABLE, job.id);
		expect(stored).toMatchObject({ cancelledAt: expect.anything(), processing: false });
	});

	it('cancel en lote con where cancela solo los elegibles', async () => {
		const db = new MemoryDatabase();
		const flexicms = instance(db, jobsConfig());
		const queuedA = await flexicms.jobs.queue({ task: 'say-hello', input: { title: 'A' } });
		const queuedB = await flexicms.jobs.queue({ task: 'say-hello', input: { title: 'B' } });
		const completed = await flexicms.jobs.queue({ task: 'say-hello', input: { title: 'C' } });
		await db.update(JOBS_TABLE, completed.id, { completedAt: new Date() });

		const cancelled = await flexicms.jobs.cancel({ where: { queue: { equals: 'default' } } });
		expect(cancelled).toHaveLength(2);
		expect(cancelled.map((job) => job.id).sort()).toEqual([queuedA.id, queuedB.id].sort());
		expect((await db.get(JOBS_TABLE, completed.id) as Record<string, unknown>).cancelledAt).toBeNull();
	});

	it('un job finalizado (completado/fallido/cancelado) no se puede cancelar', async () => {
		const db = new MemoryDatabase();
		const flexicms = instance(db, jobsConfig());
		const completed = await flexicms.jobs.queue({ task: 'say-hello', input: { title: 'X' } });
		await db.update(JOBS_TABLE, completed.id, { completedAt: new Date() });
		await expect(flexicms.jobs.cancelByID({ id: completed.id })).rejects.toMatchObject({ status: 404 });

		const failed = await flexicms.jobs.queue({ task: 'say-hello', input: { title: 'Y' } });
		await db.update(JOBS_TABLE, failed.id, { hasError: true, error: 'boom' });
		await expect(flexicms.jobs.cancelByID({ id: failed.id })).rejects.toMatchObject({ status: 404 });

		const cancelledOnce = await flexicms.jobs.queue({ task: 'say-hello', input: { title: 'Z' } });
		await flexicms.jobs.cancelByID({ id: cancelledOnce.id });
		await expect(flexicms.jobs.cancelByID({ id: cancelledOnce.id })).rejects.toMatchObject({ status: 404 });

		await expect(flexicms.jobs.cancelByID({ id: 'no-existe' })).rejects.toMatchObject({ status: 404 });
	});

	it('jobs.access.cancel: default autenticado; anónimo deniega con 403', async () => {
		const db = new MemoryDatabase();
		const flexicms = instance(db, jobsConfig());
		const job = await flexicms.jobs.queue({ task: 'say-hello', input: { title: 'Hola' } });
		// Default autenticado (R4): anónimo deniega.
		await expect(
			flexicms.jobs.cancelByID({ id: job.id, req: { user: null }, overrideAccess: false }),
		).rejects.toMatchObject({ status: 403 });
		await expect(
			flexicms.jobs.cancel({ where: {}, overrideAccess: false }),
		).rejects.toMatchObject({ status: 403 });
		// Autenticado pasa y cancela.
		const ok = await flexicms.jobs.cancelByID({
			id: job.id,
			req: { user: adminUser },
			overrideAccess: false,
		});
		expect(ok.cancelledAt).toBeDefined();
	});

	it('jobs.access.cancel custom recibe req.user; false deniega antes de tocar el job', async () => {
		const db = new MemoryDatabase();
		let seenUser: unknown;
		const flexicms = instance(db, jobsConfig({
			access: {
				cancel: ({ req }) => {
					seenUser = req.user;
					return Boolean((req.user as { roles?: string[] } | null)?.roles?.includes('admin'));
				},
			},
		}));
		const job = await flexicms.jobs.queue({ task: 'say-hello', input: { title: 'Hola' } });
		await expect(
			flexicms.jobs.cancelByID({
				id: job.id,
				req: { user: { id: 'u2', roles: ['editor'] } },
				overrideAccess: false,
			}),
		).rejects.toMatchObject({ status: 403 });
		expect(seenUser).toEqual({ id: 'u2', roles: ['editor'] });
		// El job sigue intacto.
		expect((await db.get(JOBS_TABLE, job.id) as Record<string, unknown>).cancelledAt).toBeNull();
		const cancelled = await flexicms.jobs.cancelByID({
			id: job.id,
			req: { user: adminUser },
			overrideAccess: false,
		});
		expect(cancelled.cancelledAt).toBeDefined();
	});

	it('overrideAccess default (true) no evalúa jobs.access.cancel', async () => {
		const db = new MemoryDatabase();
		let called = 0;
		const flexicms = instance(db, jobsConfig({
			access: {
				cancel: () => {
					called += 1;
					return false;
				},
			},
		}));
		const job = await flexicms.jobs.queue({ task: 'say-hello', input: { title: 'Hola' } });
		const cancelled = await flexicms.jobs.cancelByID({ id: job.id });
		expect(cancelled.cancelledAt).toBeDefined();
		expect(called).toBe(0);
	});
});

describe('jobsCollectionOverrides — R5 (jobs F5)', () => {
	const adminUser = { id: 'u1', roles: ['admin'] };

	it('sin override la colección no se registra (tabla interna invisible, D1)', () => {
		const db = new MemoryDatabase();
		const flexicms = instance(db, jobsConfig());
		expect(flexicms.config.collections.some((collection) => collection.slug === JOBS_TABLE)).toBe(false);
	});

	it('defaultJobsCollection expone slug/labels/fields/access/admin del shape interno', () => {
		const db = new MemoryDatabase();
		let seen: unknown;
		instance(db, jobsConfig({
			jobsCollectionOverrides: ({ defaultJobsCollection }) => {
				seen = defaultJobsCollection;
				return { ...defaultJobsCollection, admin: { hidden: false } };
			},
		}));
		const shape = seen as {
			slug: string;
			labels: { singular?: string };
			fields: Array<{ name: string }>;
			access: Record<string, unknown>;
			admin: { hidden: boolean };
		};
		expect(shape.slug).toBe(JOBS_TABLE);
		expect(shape.labels.singular).toBe('Job');
		expect(shape.fields.map((field) => field.name)).toEqual(expect.arrayContaining([
			'taskSlug', 'workflowSlug', 'queue', 'input', 'waitUntil', 'processing', 'hasError',
			'completedAt', 'totalTried', 'taskStatus', 'log', 'cancelledAt',
		]));
		expect(Object.keys(shape.access)).toEqual(expect.arrayContaining(['read', 'create', 'update', 'delete']));
		expect(shape.admin.hidden).toBe(true);
	});

	it('override registra flexicms_jobs: find con read admin pasa; anónimo 403', async () => {
		const db = new MemoryDatabase();
		const flexicms = instance(db, jobsConfig({
			jobsCollectionOverrides: ({ defaultJobsCollection }) => ({
				...defaultJobsCollection,
				access: {
					...defaultJobsCollection.access,
					read: ({ req }) => Boolean((req.user as { roles?: string[] } | null)?.roles?.includes('admin')),
				},
				admin: { hidden: false },
			}),
		}));
		expect(flexicms.config.collections.some((collection) => collection.slug === JOBS_TABLE)).toBe(true);

		const job = await flexicms.jobs.queue({ task: 'say-hello', input: { title: 'Hola' } });
		const visible = await flexicms.find({
			collection: JOBS_TABLE,
			user: adminUser,
			overrideAccess: false,
		});
		expect(visible.docs).toHaveLength(1);
		expect(visible.docs[0]).toMatchObject({ id: job.id, taskSlug: 'say-hello' });

		await expect(
			flexicms.find({ collection: JOBS_TABLE, user: null, overrideAccess: false }),
		).rejects.toMatchObject({ status: 403 });
	});

	it('create/update/delete genéricos siguen denegados por defecto (read-only)', async () => {
		const db = new MemoryDatabase();
		const flexicms = instance(db, jobsConfig({
			jobsCollectionOverrides: ({ defaultJobsCollection }) => ({
				...defaultJobsCollection,
				admin: { hidden: false },
			}),
		}));
		const job = await flexicms.jobs.queue({ task: 'say-hello', input: { title: 'Hola' } });
		// Default del shape interno: read autenticado — un usuario sin roles lee.
		const anyUser = await flexicms.find({
			collection: JOBS_TABLE,
			user: { id: 'u9' },
			overrideAccess: false,
		});
		expect(anyUser.docs).toHaveLength(1);
		await expect(
			flexicms.create({
				collection: JOBS_TABLE,
				data: { taskSlug: 'say-hello', queue: 'default' },
				user: adminUser,
				overrideAccess: false,
			}),
		).rejects.toMatchObject({ status: 403 });
		await expect(
			flexicms.update({
				collection: JOBS_TABLE,
				id: job.id,
				data: { queue: 'hack' },
				user: adminUser,
				overrideAccess: false,
			}),
		).rejects.toMatchObject({ status: 403 });
		await expect(
			flexicms.delete({
				collection: JOBS_TABLE,
				id: job.id,
				user: adminUser,
				overrideAccess: false,
			}),
		).rejects.toMatchObject({ status: 403 });
		// Nada cambió: sigue elegible con su cola original.
		expect((await db.get(JOBS_TABLE, job.id) as Record<string, unknown>).queue).toBe('default');
	});

	it('el override debe conservar el slug flexicms_jobs', () => {
		const db = new MemoryDatabase();
		expect(() =>
			instance(db, jobsConfig({
				jobsCollectionOverrides: ({ defaultJobsCollection }) => ({
					...defaultJobsCollection,
					slug: 'other-jobs',
				}) as never,
			})),
		).toThrow(/debe conservar el slug 'flexicms_jobs'/);
	});

	it('con override la tabla la sigue creando ensureJobsTable (skip genérico idempotente)', async () => {
		const db = new MemoryDatabase();
		const flexicms = instance(db, jobsConfig({
			jobsCollectionOverrides: ({ defaultJobsCollection }) => ({
				...defaultJobsCollection,
				admin: { hidden: false },
			}),
		}));
		await flexicms.jobs.queue({ task: 'say-hello', input: { title: 'Hola' } });
		const { results } = await flexicms.jobs.run({});
		expect(results[0].status).toBe('succeeded');
		// La corrida del runner demuestra tabla + índices intactos tras el
		// registro (ensureSchema no intentó crearla dos veces).
	});
});
