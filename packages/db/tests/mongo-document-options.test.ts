import { describe, expect, it } from 'vitest';
import { Long, MongoClient, type Document } from 'mongodb';
import { mongoAdapter } from '../src/mongo';
import type { CollectionField } from '@flexicms/core/flexi/types';

/**
 * mongodb-adapter F3/R3 — opciones de documento con el driver falsificado
 * (patrón de `mongo-direct-access.test.ts`): `allowAdditionalKeys` (R3.5),
 * `disableFallbackSort` (R3.7), `useAlternativeDropDatabase` (R3.8),
 * `useBigIntForNumberIDs` (R3.9) y el atributo `bulkOperationsSingleTransaction`
 * (R3.2). El comportamiento contra Mongo vivo se verifica en
 * `test/mongodb-adapter/document-options.int.spec.ts` (condicional MONGO_URI).
 */

interface FakeHarness {
	client: MongoClient;
	store: Map<string, Record<string, unknown>[]>;
	sortCalls: Record<string, unknown>[];
	dropDatabaseCalls: number;
	deleteManyCalls: string[];
	inserted: Map<string, Record<string, unknown>[]>;
}

function fakeClient(seed: Record<string, Record<string, unknown>[]> = {}): FakeHarness {
	const store = new Map<string, Record<string, unknown>[]>(Object.entries(seed).map(([name, docs]) => [name, docs.map((d) => ({ ...d }))]));
	const sortCalls: Record<string, unknown>[] = [];
	const harness: FakeHarness = {
		client: undefined as unknown as MongoClient,
		store,
		sortCalls,
		dropDatabaseCalls: 0,
		deleteManyCalls: [],
		inserted: new Map(),
	};
	const makeCursor = (name: string) => {
		const cursor = {
			sort(sort: Record<string, unknown>) {
				sortCalls.push(sort);
				return cursor;
			},
			collation: () => cursor,
			skip: () => cursor,
			limit: () => cursor,
			project: () => cursor,
			toArray: async () => (store.get(name) ?? []).map((doc) => ({ ...doc })),
		};
		return cursor;
	};
	harness.client = {
		db: () => ({
			collection: (name: string) => ({
				find: () => makeCursor(name),
				findOne: async (query: Record<string, unknown>) =>
					(store.get(name) ?? []).find((doc) => doc.id === query.id) ?? null,
				insertOne: async (doc: Record<string, unknown>) => {
					const list = harness.inserted.get(name) ?? [];
					list.push(doc);
					harness.inserted.set(name, list);
					(store.get(name) ?? store.set(name, []).get(name)!).push({ ...doc });
					return { insertedId: 'fake-inserted' as never };
				},
				deleteMany: async () => {
					harness.deleteManyCalls.push(name);
					store.set(name, []);
					return { deletedCount: 0 };
				},
				createIndex: async () => ({}),
			}),
			// El driver devuelve un cursor thenable, no una Promise.
			listCollections: () => ({
				toArray: async () => [...store.keys()].map((collectionName) => ({ name: collectionName })),
			}),
			dropDatabase: async () => {
				harness.dropDatabaseCalls += 1;
			},
		}),
	} as unknown as MongoClient;
	return harness;
}

const fields: CollectionField[] = [
	{ name: 'title', type: 'text' } as CollectionField,
	{ name: 'views', type: 'number' } as CollectionField,
];

/** Registra el schema de `name` en el adapter (lo hace `ensureSchema` en el core). */
async function register(adapter: ReturnType<typeof mongoAdapter>, name: string, collectionFields: CollectionField[] = fields): Promise<void> {
	await adapter.ensureColumns(name, collectionFields);
}

describe('mongoAdapter — allowAdditionalKeys (R3.5)', () => {
	it('default: las claves fuera de schema se eliminan de los resultados (list)', async () => {
		const { client } = fakeClient({
			posts: [
				{ id: 'a', title: 'A', createdAt: new Date(), updatedAt: new Date(), secret: 'fuera-de-schema' },
			],
		});
		const adapter = mongoAdapter({ client });
		await register(adapter, 'posts');
		const docs = await adapter.list('posts');
		expect(docs).toHaveLength(1);
		expect(docs[0].secret).toBeUndefined();
		expect(docs[0].title).toBe('A');
		expect(docs[0].id).toBe('a');
	});

	it('default: el strip también aplica a get/create', async () => {
		const { client } = fakeClient({
			posts: [{ id: 'a', title: 'A', createdAt: new Date(), updatedAt: new Date(), secret: 'x' }],
		});
		const adapter = mongoAdapter({ client });
		await register(adapter, 'posts');
		const doc = await adapter.get('posts', 'a');
		expect(doc?.secret).toBeUndefined();
		const created = await adapter.create('posts', { id: 'b', title: 'B', extra: 'y' });
		expect(created.extra).toBeUndefined();
	});

	it('allowAdditionalKeys: true conserva las claves ajenas', async () => {
		const { client } = fakeClient({
			posts: [
				{ id: 'a', title: 'A', createdAt: new Date(), updatedAt: new Date(), secret: 'conservado' },
			],
		});
		const adapter = mongoAdapter({ client, allowAdditionalKeys: true });
		await register(adapter, 'posts');
		const [doc] = await adapter.list('posts');
		expect(doc.secret).toBe('conservado');
	});

	it('los nombres sin schema registrado (stores de versions, escrituras directas) no se tocan', async () => {
		const { client } = fakeClient();
		const adapter = mongoAdapter({ client });
		await adapter.ensureVersionStore!('_posts_versions');
		const created = await adapter.create('_posts_versions', {
			id: 'v1', parent: 'a', version: { title: 'A', whatever: 1 }, snapshotExtra: true,
		});
		expect(created.snapshotExtra).toBe(true);
		expect((created.version as Record<string, unknown>).whatever).toBe(1);
	});

	it('la identidad y los timestamps internos siempre se conservan (R2.2)', async () => {
		const createdAt = new Date();
		const { client } = fakeClient({
			posts: [{ id: 'a', title: 'A', createdAt, updatedAt: createdAt, extra: 1 }],
		});
		const adapter = mongoAdapter({ client });
		await register(adapter, 'posts');
		const [doc] = await adapter.list('posts');
		expect(doc.id).toBe('a');
		expect(doc.createdAt).toBe(createdAt.toISOString());
		expect(doc.updatedAt).toBe(createdAt.toISOString());
	});
});

describe('mongoAdapter — disableFallbackSort (R3.7)', () => {
	it('default: sort por campo no único añade el tiebreaker id', async () => {
		const { client, sortCalls } = fakeClient({ posts: [] });
		const adapter = mongoAdapter({ client });
		await adapter.list('posts', { sort: [{ field: 'title', direction: 'asc' }] });
		expect(sortCalls[0]).toEqual({ title: 1, id: 1 });
	});

	it('disableFallbackSort: true no añade el tiebreaker', async () => {
		const { client, sortCalls } = fakeClient({ posts: [] });
		const adapter = mongoAdapter({ client, disableFallbackSort: true });
		await adapter.list('posts', { sort: [{ field: 'title', direction: 'desc' }] });
		expect(sortCalls[0]).toEqual({ title: -1 });
	});

	it('ordenar por id (único) no añade tiebreaker', async () => {
		const { client, sortCalls } = fakeClient({ posts: [] });
		const adapter = mongoAdapter({ client });
		await adapter.list('posts', { sort: [{ field: 'id', direction: 'asc' }] });
		expect(sortCalls[0]).toEqual({ id: 1 });
	});

	it('sin sort explícito se mantiene el default createdAt desc, sin tiebreaker', async () => {
		const { client, sortCalls } = fakeClient({ posts: [] });
		const adapter = mongoAdapter({ client });
		await adapter.list('posts');
		expect(sortCalls[0]).toEqual({ createdAt: -1 });
	});
});

describe('mongoAdapter — useAlternativeDropDatabase (R3.8)', () => {
	it('default: dropDatabase nativo', async () => {
		const harness = fakeClient({ posts: [], items: [] });
		const adapter = mongoAdapter({ client: harness.client });
		await adapter.dropDatabase!();
		expect(harness.dropDatabaseCalls).toBe(1);
		expect(harness.deleteManyCalls).toEqual([]);
	});

	it('alternativo: deleteMany({}) sobre cada colección en lugar del comando nativo', async () => {
		const harness = fakeClient({ posts: [{ id: 'a' }], items: [] });
		const adapter = mongoAdapter({ client: harness.client, useAlternativeDropDatabase: true });
		await adapter.dropDatabase!();
		expect(harness.dropDatabaseCalls).toBe(0);
		expect(harness.deleteManyCalls.sort()).toEqual(['items', 'posts']);
		expect((await adapter.list('posts'))).toEqual([]);
	});
});

describe('mongoAdapter — useBigIntForNumberIDs (R3.9)', () => {
	it('con la opción, un id numérico/bigint se persiste como int64 (Long) exacto', async () => {
		const { client, inserted } = fakeClient();
		const adapter = mongoAdapter({ client, useBigIntForNumberIDs: true });
		await register(adapter, 'posts');
		const bigID = 9151314442816847880n; // no cabe en un double seguro
		await adapter.create('posts', { id: bigID, title: 'A' });
		const stored = inserted.get('posts')![0];
		expect(stored.id).toBeInstanceOf(Long);
		expect((stored.id as Long).toBigInt()).toBe(bigID);
	});

	it('con la opción, la lectura devuelve BigInt para ids no seguros y number para seguros', async () => {
		const { client } = fakeClient({
			posts: [
				{ id: Long.fromBigInt(42n), title: 'safe', createdAt: new Date(), updatedAt: new Date() },
				{ id: Long.fromBigInt(9151314442816847880n), title: 'unsafe', createdAt: new Date(), updatedAt: new Date() },
			],
		});
		const adapter = mongoAdapter({ client, useBigIntForNumberIDs: true });
		await register(adapter, 'posts');
		const docs = await adapter.list('posts');
		expect(docs.find((d) => d.title === 'safe')?.id).toBe(42);
		expect(docs.find((d) => d.title === 'unsafe')?.id).toBe(9151314442816847880n);
	});

	it('sin la opción, un Long no seguro se devuelve degradado a string (comportamiento del toJSON del driver)', async () => {
		const { client } = fakeClient({
			posts: [{ id: Long.fromBigInt(9151314442816847880n), title: 'x', createdAt: new Date(), updatedAt: new Date() }],
		});
		const adapter = mongoAdapter({ client });
		await register(adapter, 'posts');
		const [doc] = await adapter.list('posts');
		expect(doc.id).toBe('9151314442816847880');
	});
});

describe('mongoAdapter — bulkOperationsSingleTransaction (R3.2)', () => {
	it('la opción se propaga como atributo del contrato (default false)', () => {
		const { client } = fakeClient();
		expect(mongoAdapter({ client }).bulkOperationsSingleTransaction).toBe(false);
		expect(mongoAdapter({ client, bulkOperationsSingleTransaction: true }).bulkOperationsSingleTransaction).toBe(true);
	});
});
