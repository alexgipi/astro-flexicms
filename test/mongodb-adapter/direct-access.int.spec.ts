import { describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { MongoClient } from 'mongodb';
import { mongoAdapter, type MongoAdapter } from '@flexicms/db/mongo';
import { createFlexicms } from '@flexicms/core/local-api';
import type { FlexiCmsConfig } from '@flexicms/core/flexi';

/**
 * spec `specs/database/mongodb-adapter/` F2/R2 — acceso directo contra Mongo
 * vivo: tras la inicialización, `flexicms.db.collections[slug]`/`.globals`/
 * `.versions[slug]` exponen las colecciones nativas del driver con los
 * mismos nombres internos (R2.2). El acceso es responsabilidad del consumidor:
 * una inserción directa (sin Local API) es visible para la Local API.
 *
 * Condicional: se salta sin `MONGO_URI` (patrón de `test/migrations/`).
 */
const MONGO_URI = process.env.MONGO_URI;

describe.skipIf(!MONGO_URI)('mongodb-adapter R2 — acceso directo (live, condicional)', () => {
	it('expone colecciones nativas con los nombres internos y sin interponer la Local API', async () => {
		const client = new MongoClient(MONGO_URI as string, { serverSelectionTimeoutMS: 5_000 });
		const dbName = `flexicms_da_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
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
			const config: FlexiCmsConfig = {
				name: 'direct-access-int-test',
				db: adapter,
				collections: [
					{
						slug: 'posts',
						labels: { singular: 'Post', plural: 'Posts' },
						fields: [{ name: 'title', type: 'text' }],
						versions: true,
					},
				],
				globals: [
					{
						slug: 'site_settings',
						labels: { singular: 'Settings', plural: 'Settings' },
						fields: [{ name: 'company_name', type: 'text' }],
						versions: true,
					},
				],
			} as unknown as FlexiCmsConfig;
			const flexicms = createFlexicms(config);

			// La primera operación corre ensureSchema → registro de nombres.
			expect((await flexicms.find({ collection: 'posts' })).docs).toEqual([]);

			const direct = flexicms.db as MongoAdapter;
			// R2.1: handles nativos por slug, nombres internos exactos.
			expect(direct.collections.posts.collectionName).toBe('posts');
			expect(direct.globals.site_settings.collectionName).toBe('site_settings');
			expect(direct.versions.posts.collectionName).toBe('_posts_versions');
			expect(direct.versions.site_settings.collectionName).toBe('_global_site_settings_versions');

			// R2.2: sin casting/validación ni access control — el write directo
			// (bajo responsabilidad del consumidor) es visible para la Local API.
			await direct.collections.posts.insertOne({
				id: 'direct-1',
				title: 'escrito-directo',
				createdAt: new Date(),
				updatedAt: new Date(),
			});
			const doc = await flexicms.findByID({ collection: 'posts', id: 'direct-1' });
			expect(doc?.title).toBe('escrito-directo');

			// El global singleton creado por ensureSchema vive en la colección nativa.
			const singleton = await direct.globals.site_settings.findOne({ globalType: 'site_settings' });
			expect(singleton?.globalType).toBe('site_settings');
			expect(singleton?.id).toBeTruthy();

			// Slug no registrado: error explícito, no handle silencioso.
			expect(() => (direct.collections as Record<string, unknown>).unknown).toThrow(/R2\.2/);
		} finally {
			await client.db(dbName).dropDatabase();
			await client.close();
		}
	});
});
