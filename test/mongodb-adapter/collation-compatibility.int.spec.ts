import { describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { MongoClient } from 'mongodb';
import { compatibilityOptions, mongoAdapter } from '@flexicms/db/mongo';
import { createFlexicms } from '@flexicms/core/local-api';
import type { FlexiCmsConfig } from '@flexicms/core/flexi';

/**
 * spec `specs/database/mongodb-adapter/` F4 — collation y compatibilidad
 * contra Mongo vivo: sort con reglas del idioma (locale threadeado, R3.4) y
 * smoke de los presets `compatibilityOptions` (R4.1).
 *
 * Condicional: se salta sin `MONGO_URI` (patrón de `direct-access.int.spec.ts`).
 */
const MONGO_URI = process.env.MONGO_URI;

describe.skipIf(!MONGO_URI)('mongodb-adapter F4 — collation y compatibilidad (live, condicional)', () => {
	it('R3.4: collation ordena strings con reglas del locale (acentos alfabéticos)', async () => {
		const client = new MongoClient(MONGO_URI as string, { serverSelectionTimeoutMS: 5_000 });
		const dbName = `flexicms_coll_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
		try {
			await client.connect();
		} catch (error) {
			// Sin close() los monitors de topología quedan vivos en el worker.
			await client.close().catch(() => undefined);
			throw error;
		}
		await client.db(dbName).dropDatabase();
		try {
			const config: FlexiCmsConfig = {
				name: 'collation-int-test',
				db: mongoAdapter({ client, dbName, collation: { strength: 1 } }),
				localization: { locales: ['en', 'es'], defaultLocale: 'es' },
				collections: [
					{
						slug: 'posts',
						labels: { singular: 'Post', plural: 'Posts' },
						fields: [{ name: 'title', type: 'text' }],
					},
				],
			} as unknown as FlexiCmsConfig;
			const flexicms = createFlexicms(config);
			// Sin collation (binario), 'Á' (U+00C1) ordena después de 'z'.
			for (const title of ['zebra', 'apple', 'Árbol', 'Ábaco']) {
				await flexicms.create({ collection: 'posts', data: { title } });
			}
			const { docs } = await flexicms.find({
				collection: 'posts',
				sort: [{ field: 'title', direction: 'asc' }],
				locale: 'es',
			});
			expect(docs.map((d) => d.title)).toEqual(['Ábaco', 'apple', 'Árbol', 'zebra']);
		} finally {
			await client.db(dbName).dropDatabase();
			await client.close();
		}
	});

	it('R4.1: los presets de compatibilityOptions son consumibles por mongoAdapter', async () => {
		const client = new MongoClient(MONGO_URI as string, { serverSelectionTimeoutMS: 5_000 });
		const dbName = `flexicms_compat_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
		try {
			await client.connect();
		} catch (error) {
			// Sin close() los monitors de topología quedan vivos en el worker.
			await client.close().catch(() => undefined);
			throw error;
		}
		await client.db(dbName).dropDatabase();
		try {
			const adapter = mongoAdapter({ client, dbName, ...compatibilityOptions.cosmosdb });
			const config: FlexiCmsConfig = {
				name: 'compat-int-test',
				db: adapter,
				collections: [
					{
						slug: 'posts',
						labels: { singular: 'Post', plural: 'Posts' },
						fields: [{ name: 'title', type: 'text' }],
					},
				],
			} as unknown as FlexiCmsConfig;
			const flexicms = createFlexicms(config);
			const doc = await flexicms.create({ collection: 'posts', data: { title: 'cosmos' } });
			expect(doc.title).toBe('cosmos');
			// Cosmos preset: transacciones deshabilitadas → beginTransaction null.
			expect(await adapter.beginTransaction!()).toBeNull();
		} finally {
			await client.db(dbName).dropDatabase();
			await client.close();
		}
	});
});
