import { describe, expect, it } from 'vitest';
import { MongoClient, type Collection, type Document } from 'mongodb';
import { mongoAdapter } from '../src/mongo';

/**
 * mongodb-adapter F2/R2 — acceso directo: el registro de nombres canónicos
 * (lo llena `ensureSchema` vía `registerDirectAccessNames`) alimenta los
 * handles nativos por slug con exactamente los nombres internos del adapter
 * (R2.2). El client se falsifica: `database.collection(name)` devuelve un
 * sentinel con el nombre pedido; el acceso real al driver se verifica en
 * `test/mongodb-adapter/direct-access.int.spec.ts` (condicional MONGO_URI).
 */
function fakeClient(): { client: MongoClient; requested: string[] } {
	const requested: string[] = [];
	// El driver real cachea el handle por nombre; el fake replica eso.
	const handles = new Map<string, { __collectionName: string }>();
	const client = {
		db: () => ({
			collection: (name: string) => {
				requested.push(name);
				let handle = handles.get(name);
				if (handle === undefined) {
					handle = { __collectionName: name };
					handles.set(name, handle);
				}
				return handle;
			},
		}),
	} as unknown as MongoClient;
	return { client, requested };
}

function handle(adapter: ReturnType<typeof mongoAdapter>, kind: 'collections' | 'globals' | 'versions', slug: string): { __collectionName: string } {
	return (adapter[kind] as Record<string, { __collectionName: string }>)[slug];
}

describe('mongoAdapter — acceso directo (R2)', () => {
	it('registerDirectAccessNames expone el handle nativo con el nombre interno (= slug)', () => {
		const { client, requested } = fakeClient();
		const adapter = mongoAdapter({ client });
		adapter.registerDirectAccessNames!({ collections: ['posts'], globals: ['site_settings'] });
		expect(handle(adapter, 'collections', 'posts').__collectionName).toBe('posts');
		expect(handle(adapter, 'globals', 'site_settings').__collectionName).toBe('site_settings');
		expect(requested).toEqual(['posts', 'site_settings']);
	});

	it('versions resuelve el nombre completo del store registrado (sufijo por scope)', () => {
		const { client } = fakeClient();
		const adapter = mongoAdapter({ client });
		adapter.registerDirectAccessNames!({
			versions: [
				{ slug: 'posts', name: '_posts_versions' },
				{ slug: 'site_settings', name: '_global_site_settings_versions' },
			],
		});
		expect(handle(adapter, 'versions', 'posts').__collectionName).toBe('_posts_versions');
		expect(handle(adapter, 'versions', 'site_settings').__collectionName).toBe('_global_site_settings_versions');
	});

	it('el nombre registrado coincide con el que expone getVersionsTableName (R2.2)', () => {
		const { client } = fakeClient();
		const adapter = mongoAdapter({ client });
		adapter.registerDirectAccessNames!({
			versions: [
				{ slug: 'posts', name: adapter.getVersionsTableName!('posts', 'collection') },
				{ slug: 'site_settings', name: adapter.getVersionsTableName!('site_settings', 'global') },
			],
		});
		expect(handle(adapter, 'versions', 'posts').__collectionName).toBe('_posts_versions');
		expect(handle(adapter, 'versions', 'site_settings').__collectionName).toBe('_global_site_settings_versions');
	});

	it('un slug no registrado falla con error explícito nombrando R2.2 (sin handle silencioso)', () => {
		const { client } = fakeClient();
		const adapter = mongoAdapter({ client });
		expect(() => (adapter.collections as Record<string, Collection<Document>>).nope).toThrow(/R2\.2/);
		expect(() => (adapter.collections as Record<string, Collection<Document>>).nope).toThrow(/'collections\.nope'/);
	});

	it('re-registro (ensureSchema idempotente) no duplica ni rompe el acceso', () => {
		const { client } = fakeClient();
		const adapter = mongoAdapter({ client });
		adapter.registerDirectAccessNames!({ collections: ['posts'] });
		adapter.registerDirectAccessNames!({ collections: ['posts'] });
		expect(handle(adapter, 'collections', 'posts').__collectionName).toBe('posts');
	});

	it('el handle es estable entre accesos (misma colección nativa por slug)', () => {
		const { client } = fakeClient();
		const adapter = mongoAdapter({ client });
		adapter.registerDirectAccessNames!({ collections: ['posts'] });
		const first = handle(adapter, 'collections', 'posts');
		const second = handle(adapter, 'collections', 'posts');
		expect(first).toBe(second);
	});
});
