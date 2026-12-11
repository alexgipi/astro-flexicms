import { describe, expect, it } from 'vitest';
import { MongoClient, type CollationOptions } from 'mongodb';
import { compatibilityOptions, mongoAdapter } from '../src/mongo';
import type { CollectionField } from '@flexicms/core/flexi/types';

/**
 * mongodb-adapter F4 — collation (R3.4) y compatibilityOptions (R4.1) con el
 * driver falsificado: la collation se aplica en `list` con el locale
 * threadeado (default 'en') y los presets se esparcen sobre `mongoAdapter`.
 * El sort con reglas de idioma real se verifica en
 * `test/mongodb-adapter/collation-compatibility.int.spec.ts` (MONGO_URI).
 */

function fakeClient(): {
	client: MongoClient;
	collationCalls: Array<CollationOptions | undefined>;
} {
	const collationCalls: Array<CollationOptions | undefined> = [];
	const cursor = {
		sort: () => cursor,
		collation: (collation: CollationOptions) => {
			collationCalls.push(collation);
			return cursor;
		},
		skip: () => cursor,
		limit: () => cursor,
		project: () => cursor,
		toArray: async () => [] as Record<string, unknown>[],
	};
	const client = {
		db: () => ({
			collection: () => ({
				find: () => cursor,
			}),
		}),
	} as unknown as MongoClient;
	return { client, collationCalls };
}

const rankFields: CollectionField[] = [
	{ name: 'title', type: 'text' } as CollectionField,
	{ name: '_order', type: 'number', index: true, orderableRank: true } as CollectionField,
];

describe('mongoAdapter — collation (R3.4)', () => {
	it('habilitada: aplica collation con el locale threadeado y las opciones propias', async () => {
		const { client, collationCalls } = fakeClient();
		const adapter = mongoAdapter({ client, collation: { strength: 1 } });
		await adapter.list('posts', { sort: [{ field: 'title', direction: 'asc' }], locale: 'es' });
		expect(collationCalls).toEqual([{ locale: 'es', strength: 1 }]);
	});

	it('sin locale en la operación, defaultea a "en"', async () => {
		const { client, collationCalls } = fakeClient();
		const adapter = mongoAdapter({ client, collation: { strength: 3 } });
		await adapter.list('posts', { sort: [{ field: 'title', direction: 'asc' }] });
		expect(collationCalls).toEqual([{ locale: 'en', strength: 3 }]);
	});

	it('sin la opción collation no se aplica ninguna (comportamiento invariante)', async () => {
		const { client, collationCalls } = fakeClient();
		const adapter = mongoAdapter({ client });
		await adapter.list('posts', { sort: [{ field: 'title', direction: 'asc' }], locale: 'es' });
		expect(collationCalls).toEqual([]);
	});

	it('los orderable rank mantienen su collation simple aunque la opción esté habilitada', async () => {
		const { client, collationCalls } = fakeClient();
		const adapter = mongoAdapter({ client, collation: { strength: 1 } });
		await adapter.ensureColumns('posts', rankFields);
		await adapter.list('posts', { sort: [{ field: '_order', direction: 'asc' }], locale: 'es' });
		expect(collationCalls).toEqual([{ locale: 'simple' }]);
	});

	it('sin sort explícito (default createdAt) la collation también se aplica', async () => {
		const { client, collationCalls } = fakeClient();
		const adapter = mongoAdapter({ client, collation: { strength: 1 } });
		await adapter.list('posts', { locale: 'es' });
		expect(collationCalls).toEqual([{ locale: 'es', strength: 1 }]);
	});
});

describe('mongoAdapter — compatibilityOptions (R4.1)', () => {
	it('expone presets esparcibles sobre mongoAdapter (Partial<MongoAdapterOptions>)', () => {
		expect(Object.keys(compatibilityOptions).sort()).toEqual(['cosmosdb', 'documentdb', 'firestore']);
		// El spread compila y se consume como opciones del adapter.
		const { client } = fakeClient();
		const adapter = mongoAdapter({ client, ...compatibilityOptions.cosmosdb });
		expect(adapter.bulkOperationsSingleTransaction).toBe(true);
	});

	it('cosmosdb deshabilita transacciones (sin soporte multi-colección)', async () => {
		const { client } = fakeClient();
		const adapter = mongoAdapter({ client, ...compatibilityOptions.cosmosdb });
		expect(await adapter.beginTransaction!()).toBeNull();
	});

	it('documentdb activa los bulk por fila', () => {
		const { client } = fakeClient();
		const adapter = mongoAdapter({ client, ...compatibilityOptions.documentdb });
		expect(adapter.bulkOperationsSingleTransaction).toBe(true);
	});

	it('firestore: sin transacciones, drop alternativo e IDs BigInt', async () => {
		const { client } = fakeClient();
		const adapter = mongoAdapter({ client, ...compatibilityOptions.firestore });
		expect(await adapter.beginTransaction!()).toBeNull();
		expect(adapter.bulkOperationsSingleTransaction).toBe(false);
	});
});
