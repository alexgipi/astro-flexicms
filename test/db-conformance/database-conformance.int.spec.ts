import { expect, it } from 'vitest';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { MongoClient } from 'mongodb';
import { Pool } from 'pg';
import { runDatabaseConformance, type DatabaseConformanceResult } from '@flexicms/db/conformance';
import { mongoAdapter } from '@flexicms/db/mongo';
import { postgresAdapter } from '@flexicms/db/postgres';
import { MemoryDatabase } from '../__helpers/memory-db';

/**
 * spec `specs/database/adapter-interface/` R4 (F3, emparejada con
 * `mongodb-adapter` F5) — suite de conformance del contrato ejecutada contra:
 *
 * 1. `MemoryDatabase` (siempre — evidencia sin entorno),
 * 2. Postgres (condicional `DATABASE_URL`),
 * 3. MongoDB (condicional `MONGO_URI`).
 *
 * El fallo se reporta como una aserción por adapter (patrón de
 * `uploads:conformance`), no como un contador.
 */
const DATABASE_URL = process.env.DATABASE_URL;
const MONGO_URI = process.env.MONGO_URI;

function assertConforms(result: DatabaseConformanceResult): void {
	console.log(`[${result.label}] ${result.passed} passed, ${result.failed} failed${result.notes.length ? ` — notas: ${result.notes.join('; ')}` : ''}`);
	assert.equal(result.failed, 0, result.failures.map((f) => `${f.check} -> ${f.detail}`).join('\n'));
}

it('adapter conformance — MemoryDatabase (fake conforme)', async () => {
	const result = await runDatabaseConformance({ label: 'memory', adapter: new MemoryDatabase() });
	assertConforms(result);
});

it.skipIf(!DATABASE_URL)('adapter conformance — Postgres (live)', async () => {
	const adapter = postgresAdapter({ pool: { connectionString: DATABASE_URL as string } });
	const result = await runDatabaseConformance({ label: 'postgres', adapter });
	assertConforms(result);
});

it.skipIf(!MONGO_URI)('adapter conformance — MongoDB (live)', async () => {
	const client = new MongoClient(MONGO_URI as string, { serverSelectionTimeoutMS: 5_000 });
	const dbName = `flexicms_conf_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
	try {
		await client.connect();
	} catch (error) {
		// Sin close() los monitors de topología quedan vivos en el worker.
		await client.close().catch(() => undefined);
		throw error;
	}
	try {
		const adapter = mongoAdapter({ client, dbName });
		const result = await runDatabaseConformance({
			label: 'mongodb',
			adapter,
			// Mongo: dropTable borra la colección del run; nombres con el prefijo del run.
			uniqueName: (base) => `conf_${base}`,
		});
		assertConforms(result);
	} finally {
		await client.db(dbName).dropDatabase();
		await client.close();
	}
});
