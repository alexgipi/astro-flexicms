import { describe, expect, it } from 'vitest';
import type { APIContext } from 'astro';
import { getFlexicms } from '@flexicms/core/local-api';
import { JOBS_TABLE } from '@flexicms/core/jobs/table';
import type { FlexiCmsConfig, JobsConfig } from '@flexicms/core/flexi/types';
import { MemoryDatabase } from '../__helpers/memory-db';

/**
 * spec `specs/jobs-queue/queues/` F3 (R2 vía 3 + R5) — endpoint REST
 * `GET /api/flexicms-jobs/run`: `limit`/`queue`/`allQueues`/`disableScheduling`
 * y `jobs.access.run` **siempre** evaluado (default autenticado; patrón
 * serverless `CRON_SECRET` con `Authorization: Bearer <secret>` desde
 * `req.headers`). Se invoca el handler exportado con un `APIContext`
 * sintético, como hace `test/astro/integration/auth-hooks.int.spec.ts`.
 */

// El handler es un módulo de `@flexicms/astro`; el paquete se consume como
// external (patrón de las suites de integración).
import { GET } from '@flexicms/astro/pages/api/flexicms-jobs/run';
import { POST } from '@flexicms/astro/pages/api/flexicms-jobs/schedule-publish';

function makeConfig(db: MemoryDatabase, jobs: JobsConfig): FlexiCmsConfig {
	return {
		name: 'jobs-rest-test',
		db,
		collections: [{ slug: 'posts', fields: [{ name: 'title', type: 'text' }] }],
		jobs,
	};
}

function makeContext(over: {
	url?: string;
	user?: Record<string, unknown> | null;
	headers?: Record<string, string>;
} = {}): APIContext {
	const url = new URL(over.url ?? 'http://localhost/api/flexicms-jobs/run');
	return {
		params: {},
		url,
		request: new Request(url.toString(), {
			headers: new Headers(over.headers ?? {}),
		}),
		locals: { user: over.user ?? null },
	} as unknown as APIContext;
}

const greetTask = (): JobsConfig['tasks'] => [
	{
		slug: 'greet',
		inputSchema: [{ name: 'name', type: 'text' }],
		handler: () => ({ output: {} }),
	},
];

describe('GET /api/flexicms-jobs/run — queues F3 (R5 access siempre)', () => {
	it('200 con user autenticado y ejecuta los jobs de la cola default', async () => {
		const db = new MemoryDatabase();
		const flexicms = getFlexicms({ config: makeConfig(db, { tasks: greetTask() }) });
		await flexicms.jobs.queue({ task: 'greet', input: { name: 'x' } });

		const response = await GET(makeContext({ user: { id: 'u1', roles: ['admin'] } }));
		expect(response.status).toBe(200);
		const body = (await response.json()) as { executed: number; failed: number; results: Array<{ status: string }> };
		expect(body.executed).toBe(1);
		expect(body.failed).toBe(0);
		expect(body.results[0].status).toBe('succeeded');
	});

	it('anónimo deniega con 403 (default autenticado) sin ejecutar nada', async () => {
		const db = new MemoryDatabase();
		const flexicms = getFlexicms({ config: makeConfig(db, { tasks: greetTask() }) });
		await flexicms.jobs.queue({ task: 'greet', input: { name: 'x' } });

		const response = await GET(makeContext());
		expect(response.status).toBe(403);
		const rows = await db.list(JOBS_TABLE);
		expect(rows.every((row) => row.processing === false)).toBe(true);
	});

	it('patrón CRON_SECRET: access.run custom inspecciona Authorization desde req.headers', async () => {
		process.env.CRON_SECRET = 's3cret';
		try {
			const db = new MemoryDatabase();
			const jobs: JobsConfig = {
				tasks: greetTask(),
				access: {
					run: ({ req }) => {
						const headers = (req as unknown as { headers?: Headers }).headers;
						const auth = headers?.get('authorization') ?? '';
						return auth === `Bearer ${process.env.CRON_SECRET}`;
					},
				},
			};
			const flexicms = getFlexicms({ config: makeConfig(db, jobs) });
			await flexicms.jobs.queue({ task: 'greet', input: { name: 'x' } });

			// Sin header (y sin sesión): 403.
			const denied = await GET(makeContext());
			expect(denied.status).toBe(403);
			// Con el secret: 200 y ejecuta (patrón serverless, sin sesión).
			const allowed = await GET(makeContext({ headers: { Authorization: 'Bearer s3cret' } }));
			expect(allowed.status).toBe(200);
			const body = (await allowed.json()) as { executed: number };
			expect(body.executed).toBe(1);
		} finally {
			delete process.env.CRON_SECRET;
		}
	});

	it('limit, queue y allQueues se respetan', async () => {
		const db = new MemoryDatabase();
		const flexicms = getFlexicms({ config: makeConfig(db, { tasks: greetTask() }) });
		for (const name of ['a', 'b', 'c']) {
			await flexicms.jobs.queue({ task: 'greet', input: { name } });
		}
		await flexicms.jobs.queue({ task: 'greet', input: { name: 'reports' }, queue: 'reports' });

		const limited = await GET(makeContext({ user: { id: 'u1' }, url: 'http://localhost/api/flexicms-jobs/run?limit=2' }));
		const limitedBody = (await limited.json()) as { results: unknown[] };
		expect(limitedBody.results).toHaveLength(2);

		const reports = await GET(makeContext({ user: { id: 'u1' }, url: 'http://localhost/api/flexicms-jobs/run?queue=reports' }));
		const reportsBody = (await reports.json()) as { results: unknown[] };
		expect(reportsBody.results).toHaveLength(1);

		const all = await GET(makeContext({ user: { id: 'u1' }, url: 'http://localhost/api/flexicms-jobs/run?allQueues=true&limit=10' }));
		const allBody = (await all.json()) as { results: unknown[] };
		// Queda solo 'c' (los anteriores ya se ejecutaron arriba): `allQueues`
		// recoge lo pendiente de todas las colas.
		expect(allBody.results).toHaveLength(1);
	});

	it('doble propósito (schedules R4 vía 3): por defecto también dispara handleSchedules; disableScheduling lo evita', async () => {
		const scheduled = (): JobsConfig['tasks'] => [
			{
				slug: 'greet',
				inputSchema: [{ name: 'name', type: 'text' }],
				handler: () => ({ output: {} }),
				schedule: [{ cron: '0 3 1 1 *', queue: 'default' }],
			},
		];

		// Sin disableScheduling: encola el schedule vencido y reporta `scheduled`.
		const db = new MemoryDatabase();
		const flexicms = getFlexicms({ config: makeConfig(db, { tasks: scheduled() }) });
		const response = await GET(makeContext({ user: { id: 'u1' } }));
		expect(response.status).toBe(200);
		const body = (await response.json()) as { executed: number; scheduled: number };
		expect(body.scheduled).toBe(1);
		// El job encolado tiene `waitUntil` futuro (próxima ocurrencia): el
		// runner de esta misma pasada no lo recoge.
		expect(body.executed).toBe(0);
		const rows = await db.list(JOBS_TABLE);
		expect(rows).toHaveLength(1);

		// disableScheduling: solo ejecuta, no toca schedules.
		const db2 = new MemoryDatabase();
		const flexicms2 = getFlexicms({ config: makeConfig(db2, { tasks: scheduled() }) });
		const plain = await GET(makeContext({
			user: { id: 'u1' },
			url: 'http://localhost/api/flexicms-jobs/run?disableScheduling=true',
		}));
		const plainBody = (await plain.json()) as { scheduled: number };
		expect(plainBody.scheduled).toBe(0);
		expect(await db2.list(JOBS_TABLE)).toHaveLength(0);
		expect(flexicms2).toBeDefined();
	});
});

describe('POST /api/flexicms-jobs/schedule-publish — versions V4.11', () => {
	const scheduledConfig = (db: MemoryDatabase): FlexiCmsConfig => ({
		name: 'schedule-publish-rest-test',
		db,
		collections: [{
			slug: 'posts',
			fields: [{ name: 'title', type: 'text' }],
			versions: { drafts: { schedulePublish: true } },
		}],
	});

	const postContext = (body: unknown, user: Record<string, unknown> | null): APIContext => {
		const url = new URL('http://localhost/api/flexicms-jobs/schedule-publish');
		return {
			params: {},
			url,
			request: new Request(url.toString(), {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(body),
			}),
			locals: { user },
		} as unknown as APIContext;
	};

	it('con sesión encola el job con waitUntil y responde 200', async () => {
		const db = new MemoryDatabase();
		getFlexicms({ config: scheduledConfig(db) });
		const response = await POST(postContext({
			collection: 'posts',
			id: 'doc-1',
			status: 'published',
			waitUntil: new Date(Date.now() + 60_000).toISOString(),
		}, { id: 'u1' }));
		expect(response.status).toBe(200);
		const body = (await response.json()) as { id: unknown };
		expect(body.id).toBeDefined();
		const rows = await db.list(JOBS_TABLE);
		expect(rows).toHaveLength(1);
		expect(rows[0].taskSlug).toBe('schedulePublish');
		expect(rows[0].processing).toBe(false);
	});

	it('anónimo deniega con 403 (jobs.access.queue) y no encola', async () => {
		const db = new MemoryDatabase();
		getFlexicms({ config: scheduledConfig(db) });
		const response = await POST(postContext({
			collection: 'posts',
			id: 'doc-1',
			status: 'published',
			waitUntil: new Date(Date.now() + 60_000).toISOString(),
		}, null));
		expect(response.status).toBe(403);
		expect(await db.list(JOBS_TABLE)).toHaveLength(0);
	});
});
