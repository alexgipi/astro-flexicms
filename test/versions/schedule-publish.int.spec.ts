import { describe, expect, it } from 'vitest';
import { getFlexicms } from '@flexicms/core/local-api';
import { JOBS_TABLE } from '@flexicms/core/jobs/table';
import { SCHEDULE_PUBLISH_TASK_SLUG } from '@flexicms/core/versions/scheduled-publish';
import { validateConfig } from '@flexicms/core/flexi/config-helpers';
import type { FlexiCmsConfig, JobsConfig } from '@flexicms/core/flexi/types';
import { MemoryDatabase } from '../__helpers/memory-db';

/**
 * versions/spec V1.7/V4.11 — `schedulePublish` encola un job interno con
 * `waitUntil` y el worker (`flexicms.jobs.run`) aplica `_status` con identidad
 * de sistema. Sin worker, el job queda pendiente: no hay timer ligado al HTTP.
 */

function makeConfig(db: MemoryDatabase, jobs: JobsConfig = {}, schedulePublish: boolean | Record<string, unknown> = true): FlexiCmsConfig {
	return {
		name: 'schedule-publish-test',
		db,
		collections: [{
			slug: 'posts',
			fields: [{ name: 'title', type: 'text' }],
			versions: { drafts: { schedulePublish } },
		}],
		globals: [{
			slug: 'settings',
			label: 'Settings',
			fields: [{ name: 'title', type: 'text' }],
			versions: { drafts: { schedulePublish } },
		}],
		jobs,
	};
}

const future = (): Date => new Date(Date.now() + 60_000);
const past = (): Date => new Date(Date.now() - 60_000);

describe('schedulePublish — versions V1.7/V4.11', () => {
	it('encola con waitUntil futuro: el run no lo recoge y el doc sigue draft', async () => {
		const db = new MemoryDatabase();
		const flexicms = getFlexicms({ config: makeConfig(db) });
		const doc = await flexicms.create({ collection: 'posts', data: { title: 'Hola', _status: 'draft' } });
		const id = String(doc.id);

		const job = await flexicms.jobs.schedulePublish({
			collection: 'posts',
			id,
			status: 'published',
			waitUntil: future(),
			overrideAccess: true,
		});
		expect(job.taskSlug).toBe(SCHEDULE_PUBLISH_TASK_SLUG);
		expect(job.processing).toBe(false);
		expect(job.input).toMatchObject({ scope: 'collection', slug: 'posts', id, status: 'published' });
		expect(await db.list(JOBS_TABLE, {})).toHaveLength(1);

		const result = await flexicms.jobs.run({ overrideAccess: true });
		expect(result.results).toHaveLength(0);
		const after = await flexicms.findByID({ collection: 'posts', id, overrideAccess: true });
		expect(after?._status).toBe('draft');
	});

	it('al vencer waitUntil el worker publica con overrideAccess (identidad de sistema)', async () => {
		const db = new MemoryDatabase();
		const flexicms = getFlexicms({ config: makeConfig(db) });
		const doc = await flexicms.create({ collection: 'posts', data: { title: 'Hola', _status: 'draft' } });
		const id = String(doc.id);
		const job = await flexicms.jobs.schedulePublish({
			collection: 'posts',
			id,
			status: 'published',
			waitUntil: future(),
			overrideAccess: true,
		});
		// Simula el paso del tiempo sin depender de reloj real.
		await db.update(JOBS_TABLE, job.id, { waitUntil: past() });

		const result = await flexicms.jobs.run({ overrideAccess: true });
		expect(result.results[0]?.status).toBe('succeeded');
		const after = await flexicms.findByID({ collection: 'posts', id, overrideAccess: true });
		expect(after?._status).toBe('published');
	});

	it('despublica un global y aplica el flag de todos los locales', async () => {
		const db = new MemoryDatabase();
		const flexicms = getFlexicms({ config: makeConfig(db) });
		await flexicms.updateGlobal({ slug: 'settings', data: { title: 'Config', _status: 'published' } });
		const job = await flexicms.jobs.schedulePublish({
			global: 'settings',
			status: 'draft',
			allLocales: true,
			waitUntil: future(),
			overrideAccess: true,
		});
		expect(job.input).toMatchObject({ scope: 'global', slug: 'settings', status: 'draft', allLocales: true });
		await db.update(JOBS_TABLE, job.id, { waitUntil: past() });

		const result = await flexicms.jobs.run({ overrideAccess: true });
		expect(result.results[0]?.status).toBe('succeeded');
		const after = await flexicms.findGlobal({ slug: 'settings', overrideAccess: true });
		expect(after?._status).toBe('draft');
	});

	it('rechaza owner sin la opción, status/id inválidos y fechas pasadas', async () => {
		const db = new MemoryDatabase();
		const disabled = getFlexicms({ config: makeConfig(db, {}, false) });
		await expect(disabled.jobs.schedulePublish({
			collection: 'posts', id: '1', status: 'published', waitUntil: future(),
		})).rejects.toThrow('no habilita versions.drafts.schedulePublish');

		const flexicms = getFlexicms({ config: makeConfig(db) });
		await expect(flexicms.jobs.schedulePublish({
			collection: 'posts', status: 'published', waitUntil: future(),
		})).rejects.toThrow('collection requiere id');
		await expect(flexicms.jobs.schedulePublish({
			collection: 'posts', id: '1', status: 'borrador' as 'draft', waitUntil: future(),
		})).rejects.toThrow("status debe ser 'published' o 'draft'");
		await expect(flexicms.jobs.schedulePublish({
			collection: 'posts', id: '1', status: 'published', waitUntil: past(),
		})).rejects.toThrow('waitUntil debe ser una fecha futura');
		await expect(flexicms.jobs.schedulePublish({
			collection: 'posts', id: '1', status: 'published', waitUntil: 'nope',
		})).rejects.toThrow('waitUntil no es una fecha válida');
	});

	it('evalúa jobs.access.queue al encolar con overrideAccess: false', async () => {
		const db = new MemoryDatabase();
		const seen: Array<Record<string, unknown> | null | undefined> = [];
		const flexicms = getFlexicms({ config: makeConfig(db, {
			access: { queue: ({ req }) => { seen.push(req.user); return Boolean(req.user); } },
		}) });

		const doc = await flexicms.create({ collection: 'posts', data: { title: 'Hola', _status: 'draft' } });
		const job = await flexicms.jobs.schedulePublish({
			collection: 'posts',
			id: String(doc.id),
			status: 'published',
			waitUntil: future(),
			overrideAccess: false,
			req: { user: { id: 'u1' } } as never,
		});
		expect(job.taskSlug).toBe(SCHEDULE_PUBLISH_TASK_SLUG);
		expect(seen).toHaveLength(1);
		expect(seen[0]).toMatchObject({ id: 'u1' });

		await expect(flexicms.jobs.schedulePublish({
			collection: 'posts',
			id: String(doc.id),
			status: 'published',
			waitUntil: future(),
			overrideAccess: false,
		})).rejects.toThrow();
		expect(seen[1]).toBeNull(); // anónimo denegado por jobs.access.queue
		expect(await db.list(JOBS_TABLE, {})).toHaveLength(1);
	});

	it('reserva el slug del task interno cuando schedulePublish está activo', () => {
		const db = new MemoryDatabase();
		const errors = validateConfig(makeConfig(db, {
			tasks: [{ slug: SCHEDULE_PUBLISH_TASK_SLUG, handler: () => ({ output: {} }) }],
		}));
		expect(errors.some((e) => e.includes('está reservado'))).toBe(true);
	});
});
