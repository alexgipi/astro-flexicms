import { describe, expect, it } from 'vitest';
import type { MongoClient } from 'mongodb';
import { mongoAdapter } from '../src/mongo';
import type { CollectionField } from '@flexicms/core/flexi/types';

/**
 * rich-text/spec R3.4 — caso `richText` del adapter Mongo: objeto nativo, sin
 * transformación, como `array`/`blocks`/`json`/`group`. Antes de este caso,
 * `createTable` fallaba con "tipo de campo no implementado todavía: 'richText'".
 *
 * El comportamiento contra Mongo vivo (validator real aplicado por el servidor)
 * se verifica en `test/mongodb-adapter/` (condicional MONGO_URI); aquí se usa el
 * driver falsificado, el patrón de `mongo-document-options.test.ts`.
 */

interface FakeHarness {
	client: MongoClient;
	store: Map<string, Record<string, unknown>[]>;
	createdCollections: { name: string; validator: unknown }[];
}

function fakeClient(seed: Record<string, Record<string, unknown>[]> = {}): FakeHarness {
	const store = new Map<string, Record<string, unknown>[]>(
		Object.entries(seed).map(([name, docs]) => [name, docs.map((d) => ({ ...d }))]),
	);
	const harness: FakeHarness = {
		client: undefined as unknown as MongoClient,
		store,
		createdCollections: [],
	};
	harness.client = {
		db: () => ({
			collection: (name: string) => ({
				find: () => {
					const cursor = {
						sort: () => cursor,
						collation: () => cursor,
						skip: () => cursor,
						limit: () => cursor,
						project: () => cursor,
						toArray: async () => (store.get(name) ?? []).map((doc) => ({ ...doc })),
					};
					return cursor;
				},
				findOne: async (query: Record<string, unknown>) =>
					(store.get(name) ?? []).find((doc) => doc.id === query.id) ?? null,
				insertOne: async (doc: Record<string, unknown>) => {
					(store.get(name) ?? store.set(name, []).get(name)!).push({ ...doc });
					return { insertedId: 'fake-inserted' as never };
				},
				createIndex: async () => ({}),
			}),
			listCollections: () => ({
				toArray: async () => [...store.keys()].map((collectionName) => ({ name: collectionName })),
			}),
			dropDatabase: async () => {
				store.clear();
			},
			createCollection: async (name: string, options: { validator?: unknown }) => {
				harness.createdCollections.push({ name, validator: options?.validator });
				store.set(name, []);
				return {} as never;
			},
		}),
	} as unknown as MongoClient;
	return harness;
}

const fields: CollectionField[] = [
	{ name: 'title', type: 'text' } as CollectionField,
	{ name: 'richBody', type: 'richText' } as CollectionField,
];

const DOC = {
	type: 'doc',
	content: [
		{ type: 'h1', content: [{ type: 'text', text: 'Titulo' }] },
		{
			type: 'paragraph',
			content: [
				{ type: 'text', text: 'enlace', marks: [{ type: 'link', attrs: { href: 'https://example.com' } }] },
			],
		},
	],
};

describe('mongoAdapter — richText (R3.4)', () => {
	it('createTable no falla y mapea el campo a validator libre, como json/array/blocks', async () => {
		const { client, createdCollections } = fakeClient();
		const adapter = mongoAdapter({ client });
		await adapter.createTable('posts', fields);

		expect(createdCollections).toHaveLength(1);
		const validator = createdCollections[0].validator as {
			$jsonSchema: { required: string[]; properties: Record<string, unknown> };
		};
		expect(validator.$jsonSchema.properties.richBody).toEqual({});
		// Sin required, el campo no entra a la lista de obligatorios del validator.
		expect(validator.$jsonSchema.required).toEqual(['id']);
	});

	it('con required, el campo entra a la lista de obligatorios del validator', async () => {
		const { client, createdCollections } = fakeClient();
		const adapter = mongoAdapter({ client });
		await adapter.createTable('posts', [
			{ name: 'title', type: 'text', required: true } as CollectionField,
			{ name: 'richBody', type: 'richText', required: true } as CollectionField,
		]);
		const validator = createdCollections[0].validator as {
			$jsonSchema: { required: string[] };
		};
		expect(validator.$jsonSchema.required).toContain('richBody');
	});

	it('el documento persiste como objeto nativo y sale idéntico (get y list)', async () => {
		const { client } = fakeClient();
		const adapter = mongoAdapter({ client });
		// Registra el schema de 'posts' en el adapter (lo hace ensureSchema en el core).
		await adapter.ensureColumns('posts', fields);

		const created = await adapter.create('posts', {
			id: 'a',
			title: 'Con rich text',
			richBody: DOC,
			createdAt: new Date(),
			updatedAt: new Date(),
		});
		expect(created.richBody).toEqual(DOC);

		const stored = await adapter.get('posts', 'a');
		expect(stored?.richBody).toEqual(DOC);
		expect(stored?.richBody).not.toBe(DOC);

		const docs = await adapter.list('posts');
		expect(docs[0].richBody).toEqual(DOC);
	});

	it('null (el vacío normalizado) no viaja: la fila no trae la clave, como cualquier campo ausente', async () => {
		const { client } = fakeClient();
		const adapter = mongoAdapter({ client });
		await adapter.ensureColumns('posts', fields);

		const created = await adapter.create('posts', {
			id: 'b',
			title: 'Sin cuerpo',
			richBody: null,
			createdAt: new Date(),
			updatedAt: new Date(),
		});
		// Decisión del adapter (línea "null y undefined no viajan"): el vacío del
		// richText es ausencia de clave, igual que un campo no enviado (R3.3).
		expect('richBody' in (created ?? {})).toBe(false);
		const stored = await adapter.get('posts', 'b');
		expect('richBody' in (stored ?? {})).toBe(false);
	});
});
