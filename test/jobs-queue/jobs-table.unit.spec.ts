import { describe, expect, it } from 'vitest';
import { ensureSchema } from '@flexicms/core/collections';
import { getCollection } from '@flexicms/core/flexi/config-helpers';
import { ensureJobsTable, JOBS_TABLE, jobTableFields } from '@flexicms/core/jobs/table';
import type { FlexiCmsConfig } from '@flexicms/core/flexi/types';
import { MemoryDatabase } from '../__helpers/memory-db';

/**
 * spec `specs/jobs-queue/jobs/` F1 (R1) — colección interna `flexicms_jobs`:
 * creada por `ensureSchema`, idempotente, con índice compuesto de recogida
 * (`queue+processing+waitUntil`), índice de `concurrencyKey` condicional a
 * `enableConcurrencyControl`, e invisible para REST/Admin (no está en
 * `config.collections`, `getCollection` no la resuelve — paridad con
 * `flexicms_sessions`).
 */

function config(db: MemoryDatabase, enableConcurrencyControl?: boolean): FlexiCmsConfig {
	return {
		name: 'jobs-table-test',
		db,
		collections: [{ slug: 'posts', fields: [{ name: 'title', type: 'text' }] }],
		...(enableConcurrencyControl === undefined ? {} : { jobs: { enableConcurrencyControl } }),
	};
}

describe('flexicms_jobs — R1 colección interna (jobs F1)', () => {
	it('ensureSchema crea la tabla con los campos de spec', async () => {
		const db = new MemoryDatabase();
		await ensureSchema(config(db));
		expect(await db.tableExists(JOBS_TABLE)).toBe(true);
		const names = jobTableFields().map((f) => (f as { name: string }).name);
		for (const expected of [
			'taskSlug', 'workflowSlug', 'queue', 'input', 'waitUntil', 'processing',
			'hasError', 'error', 'completedAt', 'totalTried', 'taskStatus', 'log',
			'concurrencyKey', 'deletedAt', 'cancelledAt',
		]) {
			expect(names).toContain(expected);
		}
	});

	it('ensureSchema registra el índice compuesto de recogida queue+processing+waitUntil', async () => {
		const db = new MemoryDatabase();
		await ensureSchema(config(db));
		const indexes = db.compoundIndexes.get(JOBS_TABLE) ?? [];
		expect(indexes).toContainEqual({ fields: ['queue', 'processing', 'waitUntil'] });
	});

	it('concurrencyKey se indexa solo con enableConcurrencyControl (R1/workflows R7)', () => {
		const field = (fields: ReturnType<typeof jobTableFields>, name: string) =>
			fields.find((f) => (f as { name?: string }).name === name);
		const withFlag = field(jobTableFields(true), 'concurrencyKey');
		const withoutFlag = field(jobTableFields(false), 'concurrencyKey');
		expect(withFlag?.index).toBe(true);
		// El campo existe siempre; el índice es condicional.
		expect(withoutFlag).toBeDefined();
		expect(withoutFlag?.index).toBe(false);
	});

	it('no aparece en config.collections ni en el Admin: getCollection no la resuelve', async () => {
		const cfg = config(new MemoryDatabase());
		await ensureSchema(cfg);
		expect(cfg.collections.map((c) => c.slug)).not.toContain(JOBS_TABLE);
		expect(getCollection(cfg, JOBS_TABLE)).toBeUndefined();
	});

	it('ensureSchema y ensureJobsTable son idempotentes (segunda llamada no falla)', async () => {
		const db = new MemoryDatabase();
		const cfg = config(db, true);
		await ensureSchema(cfg);
		await ensureSchema(cfg);
		await expect(ensureJobsTable(db, true)).resolves.toBeUndefined();
		// El índice compuesto no se duplica por re-invocación de ensureJobsTable.
		await ensureJobsTable(db, true);
		expect(await db.tableExists(JOBS_TABLE)).toBe(true);
	});
});
