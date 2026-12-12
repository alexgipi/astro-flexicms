import { it } from 'vitest';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { MongoClient } from 'mongodb';
import { Pool } from 'pg';
import { mongoAdapter } from '@flexicms/db/mongo';
import { postgresAdapter } from '@flexicms/db/postgres';
import type { CollectionField } from '@flexicms/core/flexi/types';

/**
 * spec `specs/database/indexes/` — introspección live (DoD R3/R4):
 *
 * - R3: `createdAt`/`updatedAt` quedan indexados por defecto tras
 *   `ensureIndexes` (`pg_indexes` / `collection.indexes()`), no únicos, con
 *   re-run idempotente.
 * - R4.4/R4.5: `ensureCompoundIndexes` materializa el índice compuesto con
 *   nombre determinista `_cidx` (truncado+hash en PG si excede 63 chars) y
 *   `unique: true` es un índice único plano sobre la combinación completa.
 *
 * Condicional `DATABASE_URL`/`MONGO_URI` (patrón de
 * `test/db-conformance/database-conformance.int.spec.ts`).
 */
const DATABASE_URL = process.env.DATABASE_URL;
const MONGO_URI = process.env.MONGO_URI;

const FIELDS: CollectionField[] = [
	{ name: 'title', type: 'text' },
	{ name: 'views', type: 'number' },
];

it.skipIf(!DATABASE_URL)('indexes adapter (live PG): defaults R3 + compuestos R4 en pg_indexes', async () => {
	const adapter = postgresAdapter({ pool: { connectionString: DATABASE_URL as string } });
	const rawPool = new Pool({ connectionString: DATABASE_URL as string });
	const table = `idxpg_${randomUUID().replaceAll('-', '').slice(0, 10)}`;
	const longField = `ranking_${'x'.repeat(50)}`;
	const longFields: CollectionField[] = [...FIELDS, { name: longField, type: 'number' }];

	const indexdef = async (indexName: string): Promise<string> => {
		const res = await rawPool.query(
			'SELECT indexdef FROM pg_indexes WHERE schemaname = current_schema() AND tablename = $1 AND indexname = $2',
			[table, indexName],
		);
		return res.rows[0]?.indexdef ?? '';
	};

	try {
		await adapter.createTable(table, FIELDS);
		await adapter.ensureColumns(table, FIELDS);
		await adapter.ensureIndexes(table, FIELDS);
		// Idempotencia real de los defaults (segunda pasada sin fallo).
		await adapter.ensureIndexes(table, FIELDS);

		// R3: defaults indexados, no únicos.
		for (const col of ['createdAt', 'updatedAt']) {
			const def = await indexdef(`${table}_${col}_idx`);
			assert.notEqual(def, '', `pg_indexes debe listar ${table}_${col}_idx`);
			assert.ok(def.toLowerCase().includes('create index'), `${col} default no es único`);
			assert.ok(def.includes(`"${col}"`), `${col} default indexa la columna correcta`);
		}

		// R4.4: compuesto único con nombre determinista, idempotente.
		await adapter.ensureCompoundIndexes!(table, [{ fields: ['title', 'views'], unique: true }]);
		await adapter.ensureCompoundIndexes!(table, [{ fields: ['title', 'views'], unique: true }]);
		const compound = await indexdef(`${table}_title_views_cidx`);
		assert.notEqual(compound, '', 'pg_indexes debe listar el compuesto _cidx');
		assert.ok(compound.toLowerCase().includes('create unique index'), 'unique compuesto es un CREATE UNIQUE INDEX plano');
		assert.ok(compound.includes('(title, views)'), 'indexa las columnas declaradas en orden');

		// R4.5: la combinación completa es la clave de unicidad.
		await adapter.create(table, { id: randomUUID(), title: 'Compound', views: 7 });
		await assert.rejects(
			() => adapter.create(table, { id: randomUUID(), title: 'Compound', views: 7 }),
			(error: unknown) => {
				const code = (error as { cause?: { code?: string } })?.cause?.code;
				return code === '23505' || /duplicate key/i.test(String(error));
			},
		);
		await adapter.create(table, { id: randomUUID(), title: 'Compound', views: 8 });

		// R4.4: truncado+hash cuando el nombre excede 63 chars (patrón orderableRank).
		await adapter.ensureColumns(table, longFields);
		await adapter.ensureCompoundIndexes!(table, [{ fields: ['title', longField] }]);
		const hashed = `${table.slice(0, 8)}_${createHash('sha256').update(`${table}\0${'title'}\0${longField}`).digest('hex').slice(0, 32)}_cidx`;
		const truncated = await indexdef(hashed);
		assert.notEqual(truncated, '', `pg_indexes debe listar el nombre truncado+hash (${hashed})`);
		assert.ok(truncated.toLowerCase().includes('create index'), 'el compuesto truncado no es único sin unique: true');
	} finally {
		await adapter.dropTable?.(table);
		await rawPool.end();
	}
});

it.skipIf(!MONGO_URI)('indexes adapter (live Mongo): defaults R3 + compuestos R4 en collection.indexes()', async () => {
	const client = new MongoClient(MONGO_URI as string, { serverSelectionTimeoutMS: 5_000 });
	const dbName = `flexicms_idx_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
	try {
		await client.connect();
	} catch (error) {
		// Sin close() los monitors de topología quedan vivos en el worker.
		await client.close().catch(() => undefined);
		throw error;
	}
	try {
		const adapter = mongoAdapter({ client, dbName });
		const table = 'idx_posts';
		const raw = client.db(dbName).collection(table);
		await adapter.createTable(table, FIELDS);
		await adapter.ensureIndexes(table, FIELDS);
		// Idempotencia real de los defaults (segunda pasada sin fallo).
		await adapter.ensureIndexes(table, FIELDS);

		const findIndex = async (name: string) => {
			const indexes = await raw.indexes();
			return indexes.find((index) => index.name === name);
		};

		// R3: defaults con nombre explícito no colisionable, no únicos.
		for (const col of ['createdAt', 'updatedAt']) {
			const index = await findIndex(`${table}_${col}_idx`);
			assert.ok(index, `collection.indexes() debe listar ${table}_${col}_idx`);
			assert.deepEqual(index?.key, { [col]: 1 }, `el default de ${col} indexa el campo correcto`);
			assert.notEqual(index?.unique, true, `${col} default no es único`);
		}

		// R4.4: compuesto único con nombre determinista, idempotente.
		await adapter.ensureCompoundIndexes!(table, [{ fields: ['title', 'views'], unique: true }]);
		await adapter.ensureCompoundIndexes!(table, [{ fields: ['title', 'views'], unique: true }]);
		const compound = await findIndex(`${table}_title_views_cidx`);
		assert.ok(compound, 'collection.indexes() debe listar el compuesto _cidx');
		assert.deepEqual(compound?.key, { title: 1, views: 1 }, 'indexa los campos declarados en orden');
		assert.equal(compound?.unique, true, 'unique compuesto es plano sobre la combinación');

		// R4.5: la combinación completa es la clave de unicidad.
		await adapter.create(table, { id: randomUUID(), title: 'Compound', views: 7 });
		await assert.rejects(
			() => adapter.create(table, { id: randomUUID(), title: 'Compound', views: 7 }),
			/duplicate key|E11000/i,
		);
		await adapter.create(table, { id: randomUUID(), title: 'Compound', views: 8 });
	} finally {
		await client.db(dbName).dropDatabase();
		await client.close();
	}
});
