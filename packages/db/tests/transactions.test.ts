import { describe, expect, it } from 'vitest';
import { postgresAdapter } from '../src/postgres';
import { mongoAdapter } from '../src/mongo';
import type { MongoClient } from 'mongodb';

/**
 * Fase 1 (transactions R3) — registro de transacciones del adapter Postgres.
 * El all-or-nothing físico contra PostgreSQL live se verifica en la suite de
 * integración (`test/transactions/`); aquí se cubre el contrato sin servidor:
 * deshabilitado → `null`, IDs desconocidos → error explícito, wiring de
 * capacidades y del callback sobre el mismo registro.
 */

const poolless = { connectionString: 'postgresql://invalid.invalid/db' };

describe('transactions F1 — postgresAdapter registro (R3)', () => {
	it('con transactionOptions: false, beginTransaction devuelve null (R4.1) y no abre conexiones', async () => {
		const adapter = postgresAdapter({ pool: poolless, transactionOptions: false });
		expect(await adapter.beginTransaction!()).toBeNull();
	});

	it('con transactionOptions: false el adapter no expone el callback transaction (capacidad transactions: false)', () => {
		const adapter = postgresAdapter({ pool: poolless, transactionOptions: false });
		expect(adapter.transaction).toBeUndefined();
		// El acceso directo existe pero degrada a null explícito (R3.1).
		expect(typeof adapter.beginTransaction).toBe('function');
	});

	it('beginTransaction/commitTransaction/rollbackTransaction/transactionAdapter expuestos con transacciones habilitadas', () => {
		const adapter = postgresAdapter({ pool: poolless });
		expect(typeof adapter.beginTransaction).toBe('function');
		expect(typeof adapter.commitTransaction).toBe('function');
		expect(typeof adapter.rollbackTransaction).toBe('function');
		expect(typeof adapter.transactionAdapter).toBe('function');
		expect(typeof adapter.transaction).toBe('function');
	});

	it('commitTransaction con ID desconocido falla con error explícito', async () => {
		const adapter = postgresAdapter({ pool: poolless });
		await expect(adapter.commitTransaction!('no-existe'))
			.rejects.toThrow(/no está activa/);
	});

	it('rollbackTransaction con ID desconocido falla con error explícito', async () => {
		const adapter = postgresAdapter({ pool: poolless });
		await expect(adapter.rollbackTransaction!('no-existe'))
			.rejects.toThrow(/no está activa/);
	});

	it('transactionAdapter con ID desconocido falla nombrando el caveat de hooks async (R2.4)', () => {
		const adapter = postgresAdapter({ pool: poolless });
		expect(() => adapter.transactionAdapter!('no-existe'))
			.toThrow(/R2\.4/);
	});

	it('transactionOptions invalida isolationLevel desconocido al construir', () => {
		expect(() =>
			postgresAdapter({ pool: poolless, transactionOptions: { isolationLevel: 'banana' as 'serializable' } }),
		).toThrow(/isolationLevel/);
	});
});

/**
 * Fase 3 (transactions R1) — mongoAdapter: `transactionOptions`, detección de
 * replica set y modo degradado. Sin servidor: el client se falsifica con la
 * topology declarada; el all-or-nothing real sobre replica set se verifica en
 * la suite de integración (`test/transactions/`, condicional `MONGO_URI`).
 */
function fakeMongoClient(topologyType: string): MongoClient {
	return {
		connect: async () => undefined,
		topology: { description: { type: topologyType } },
		db: () => ({
			collection: () => {
				throw new Error('no se esperan operaciones de datos');
			},
			listCollections: async () => ({ toArray: async () => [] }),
		}),
	} as unknown as MongoClient;
}

describe('transactions F3 — mongoAdapter (R1)', () => {
	it('transactionOptions: false deshabilita (R4.1): beginTransaction → null y sin callback transaction', async () => {
		const adapter = mongoAdapter({ client: fakeMongoClient('ReplicaSetWithPrimary'), transactionOptions: false });
		expect(adapter.transaction).toBeUndefined();
		expect(await adapter.beginTransaction!()).toBeNull();
	});

	it('sin replica set (Single): beginTransaction → null con un único aviso de modo degradado (R1.2)', async () => {
		const warnings: string[] = [];
		const originalWarn = console.warn;
		console.warn = (message: string) => void warnings.push(message);
		try {
			const adapter = mongoAdapter({ client: fakeMongoClient('Single') });
			expect(await adapter.beginTransaction!()).toBeNull();
			expect(await adapter.beginTransaction!()).toBeNull();
		} finally {
			console.warn = originalWarn;
		}
		expect(warnings).toHaveLength(1);
		expect(warnings[0]).toMatch(/replica set/);
	});

	it('con replica set declarado expone transaction y acceso directo por ID', () => {
		const adapter = mongoAdapter({ client: fakeMongoClient('ReplicaSetWithPrimary') });
		expect(typeof adapter.transaction).toBe('function');
		expect(typeof adapter.beginTransaction).toBe('function');
		expect(typeof adapter.commitTransaction).toBe('function');
		expect(typeof adapter.rollbackTransaction).toBe('function');
		expect(typeof adapter.transactionAdapter).toBe('function');
	});

	it('sin replica set, el callback transaction degrada a fn sin transacción (R1.2)', async () => {
		const warnings: string[] = [];
		const originalWarn = console.warn;
		console.warn = (message: string) => void warnings.push(message);
		try {
			const adapter = mongoAdapter({ client: fakeMongoClient('Single') });
			const seen: string[] = [];
			await adapter.transaction!(async (tx) => {
				seen.push(tx === (adapter as unknown) ? 'same' : 'other');
				return 7;
			});
			expect(seen).toEqual(['same']);
		} finally {
			console.warn = originalWarn;
		}
		expect(warnings).toHaveLength(1);
	});

	it('commit/rollback/transactionAdapter con ID desconocido fallan con error explícito (R2.4)', async () => {
		const adapter = mongoAdapter({ client: fakeMongoClient('ReplicaSetWithPrimary') });
		await expect(adapter.commitTransaction!('no-existe')).rejects.toThrow(/no está activa/);
		await expect(adapter.rollbackTransaction!('no-existe')).rejects.toThrow(/no está activa/);
		expect(() => adapter.transactionAdapter!('no-existe')).toThrow(/R2\.4/);
	});
});
