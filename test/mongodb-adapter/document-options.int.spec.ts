import { describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { MongoClient } from 'mongodb';
import { mongoAdapter, type MongoAdapter } from '@flexicms/db/mongo';
import { createFlexicms } from '@flexicms/core/local-api';
import type { FlexiCmsConfig } from '@flexicms/core/flexi';

/**
 * spec `specs/database/mongodb-adapter/` F3 — opciones de documento contra
 * Mongo vivo: strip de claves ajenas (R3.5), fallback sort (R3.7),
 * `dropDatabase` alternativo (R3.8) e IDs int64/BigInt (R3.9).
 *
 * Condicional: se salta sin `MONGO_URI` (patrón de `direct-access.int.spec.ts`).
 * `bulkOperationsSingleTransaction` (R3.2) queda cubierto en unit — requiere
 * replica set para transacciones reales.
 */
const MONGO_URI = process.env.MONGO_URI;

function makeConfig(adapter: MongoAdapter): FlexiCmsConfig {
	return {
		name: 'document-options-int-test',
		db: adapter,
		collections: [
			{
				slug: 'posts',
				labels: { singular: 'Post', plural: 'Posts' },
				fields: [
					{ name: 'title', type: 'text' },
					{ name: 'views', type: 'number' },
				],
			},
		],
	} as unknown as FlexiCmsConfig;
}

describe.skipIf(!MONGO_URI)('mongodb-adapter F3 — opciones de documento (live, condicional)', () => {
	it('R3.5: por defecto el strip oculta claves ajenas; allowAdditionalKeys las conserva', async () => {
		const client = new MongoClient(MONGO_URI as string, { serverSelectionTimeoutMS: 5_000 });
		const dbName = `flexicms_opts_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
		try {
			await client.connect();
		} catch (error) {
			// Sin close() los monitors de topología quedan vivos en el worker.
			await client.close().catch(() => undefined);
			throw error;
		}
		await client.db(dbName).dropDatabase();
		try {
			const adapter = mongoAdapter({ client, dbName });
			const flexicms = createFlexicms(makeConfig(adapter));
			await flexicms.create({ collection: 'posts', data: { title: 'limpio' } });

			// Escritura directa con una clave fuera de schema (responsabilidad
			// del consumidor, R2.2).
			const direct = flexicms.db as MongoAdapter;
			await direct.collections.posts.insertOne({
				id: 'legacy-1',
				title: 'legacy',
				legacyMeta: 'antes-del-schema',
				createdAt: new Date(),
				updatedAt: new Date(),
			});

			const stripped = await flexicms.findByID({ collection: 'posts', id: 'legacy-1' });
			expect((stripped as Record<string, unknown>).legacyMeta).toBeUndefined();
			expect(stripped?.title).toBe('legacy');

			// Segunda instancia sobre la misma base con allowAdditionalKeys.
			const keeping = createFlexicms(makeConfig(
				mongoAdapter({ client, dbName, allowAdditionalKeys: true }),
			));
			const kept = await keeping.findByID({ collection: 'posts', id: 'legacy-1' });
			expect((kept as Record<string, unknown>).legacyMeta).toBe('antes-del-schema');
		} finally {
			await client.db(dbName).dropDatabase();
			await client.close();
		}
	});

	it('R3.7: el fallback sort ordena de forma consistente por (campo, id)', async () => {
		const client = new MongoClient(MONGO_URI as string, { serverSelectionTimeoutMS: 5_000 });
		const dbName = `flexicms_sort_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
		try {
			await client.connect();
		} catch (error) {
			// Sin close() los monitors de topología quedan vivos en el worker.
			await client.close().catch(() => undefined);
			throw error;
		}
		await client.db(dbName).dropDatabase();
		try {
			const flexicms = createFlexicms(makeConfig(mongoAdapter({ client, dbName })));
			const ids: string[] = [];
			for (const title of ['igual', 'igual', 'igual']) {
				const doc = await flexicms.create({ collection: 'posts', data: { title, views: 1 } });
				ids.push(String(doc.id));
			}
			const { docs } = await flexicms.find({ collection: 'posts', sort: [{ field: 'title', direction: 'asc' }] });
			expect(docs).toHaveLength(3);
			const order = docs.map((d) => String(d.id));
			expect(order).toEqual([...ids].sort());
		} finally {
			await client.db(dbName).dropDatabase();
			await client.close();
		}
	});

	it('R3.8: useAlternativeDropDatabase vacía las colecciones sin dropDatabase nativo', async () => {
		const client = new MongoClient(MONGO_URI as string, { serverSelectionTimeoutMS: 5_000 });
		const dbName = `flexicms_alt_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
		try {
			await client.connect();
		} catch (error) {
			// Sin close() los monitors de topología quedan vivos en el worker.
			await client.close().catch(() => undefined);
			throw error;
		}
		await client.db(dbName).dropDatabase();
		try {
			const adapter = mongoAdapter({ client, dbName, useAlternativeDropDatabase: true });
			const flexicms = createFlexicms(makeConfig(adapter));
			await flexicms.create({ collection: 'posts', data: { title: 'x' } });
			expect((await flexicms.find({ collection: 'posts' })).docs.length).toBeGreaterThan(0);

			await adapter.dropDatabase!();
			// Las colecciones siguen existiendo (deleteMany), pero vacías.
			expect(await adapter.count('posts', {})).toBe(0);
			const names = await client.db(dbName).listCollections({}, { nameOnly: true }).toArray();
			expect(names.map((n) => n.name)).toContain('posts');
		} finally {
			await client.db(dbName).dropDatabase();
			await client.close();
		}
	});

	it('R3.9: useBigIntForNumberIDs persiste int64 exacto y lo devuelve como BigInt', async () => {
		const client = new MongoClient(MONGO_URI as string, { serverSelectionTimeoutMS: 5_000 });
		const dbName = `flexicms_big_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
		try {
			await client.connect();
		} catch (error) {
			// Sin close() los monitors de topología quedan vivos en el worker.
			await client.close().catch(() => undefined);
			throw error;
		}
		await client.db(dbName).dropDatabase();
		try {
			const adapter = mongoAdapter({ client, dbName, useBigIntForNumberIDs: true });
			const flexicms = createFlexicms(makeConfig(adapter));
			await flexicms.find({ collection: 'posts' }); // ensureSchema
			const bigID = 9151314442816847880n;
			await adapter.create('posts', { id: bigID, title: 'int64' });
			const raw = await client.db(dbName).collection('posts').findOne({ title: 'int64' });
			expect(String(raw?.id)).toBe(bigID.toString());
			const docs = await adapter.list('posts');
			expect(docs.find((d) => d.title === 'int64')?.id).toBe(bigID);
		} finally {
			await client.db(dbName).dropDatabase();
			await client.close();
		}
	});
});
