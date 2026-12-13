import { describe, expect, it } from 'vitest';
import type { DatabaseAdapter } from '../src/types';
import {
	REQUIRED_ADAPTER_METHODS,
	adapterCapabilities,
	missingAdapterMethods,
	reportAdapterCapabilities,
	resolveAdapterCapabilities,
} from '../src/capabilities';

/**
 * Fase 2 — resolvedor de capacidades único (adapter-interface R1.2/R1.3) y
 * reporte informativo de inicialización (R3.3).
 */

/** Adapter conforme mínimo: solo los 10 obligatorios, sin ninguna capacidad opcional. */
function makeRequiredOnlyAdapter(): DatabaseAdapter {
	return {
		async tableExists() {
			return false;
		},
		async createTable() {},
		async ensureColumns() {},
		async ensureIndexes() {},
		async list() {
			return [];
		},
		async get() {
			return null;
		},
		async count() {
			return 0;
		},
		async create() {
			return {};
		},
		async update() {
			return null;
		},
		async delete() {
			return null;
		},
	};
}

/** Adapter completo: todos los opcionales de R1.2 + `nativeGeo` (R1.3). */
function makeFullAdapter(): DatabaseAdapter {
	return {
		...makeRequiredOnlyAdapter(),
		async dropTable() {},
		async listColumns() {
			return [];
		},
		columnTypeOf() {
			return 'TEXT';
		},
		async dropColumn() {},
		async migrateTimestamps() {},
		async distinct() {
			return { values: [], total: 0 };
		},
		async transaction<T>(fn: (adapter: DatabaseAdapter) => Promise<T>): Promise<T> {
			return fn(this);
		},
		// transactions R3: acceso directo por ID.
		async beginTransaction() {
			return null;
		},
		async commitTransaction() {},
		async rollbackTransaction() {},
		transactionAdapter() {
			return this as unknown as DatabaseAdapter;
		},
		async ensureVersionStore() {},
		getVersionsTableName(slug: string, scope: 'collection' | 'global') {
			return `_${scope === 'global' ? 'global_' : ''}${slug}_versions`;
		},
		nativeGeo: true,
		async geoCandidates() {
			return [];
		},
		// mongodb-adapter R3.8: dropDatabase (sujeto de tests).
		async dropDatabase() {},
		// indexes R4: índices compuestos.
		async ensureCompoundIndexes() {},
		// globals: migración de la tabla del global a id + `globalType`.
		async normalizeGlobalTable() { return false; },
	};
}

describe('missingAdapterMethods (R1.1)', () => {
	it('un adapter con los 10 obligatorios no reporta faltantes', () => {
		expect(missingAdapterMethods(makeRequiredOnlyAdapter())).toEqual([]);
		expect(missingAdapterMethods(makeFullAdapter())).toEqual([]);
	});

	it('reporta los obligatorios ausentes en el orden del contrato', () => {
		const partial = {
			tableExists: async () => false,
			ensureColumns: async () => undefined,
			list: async () => [],
			delete: async () => null,
		};
		expect(missingAdapterMethods(partial)).toEqual([
			'createTable',
			'ensureIndexes',
			'get',
			'count',
			'create',
			'update',
		]);
	});

	it('un miembro no función cuenta como ausente', () => {
		const fakeCount = { ...makeRequiredOnlyAdapter(), count: 5 } as unknown as DatabaseAdapter;
		expect(missingAdapterMethods(fakeCount)).toEqual(['count']);
	});

	it('un valor no objeto reporta todos los obligatorios', () => {
		expect(missingAdapterMethods(null)).toEqual([...REQUIRED_ADAPTER_METHODS]);
		expect(missingAdapterMethods(undefined)).toEqual([...REQUIRED_ADAPTER_METHODS]);
		expect(missingAdapterMethods('postgres')).toEqual([...REQUIRED_ADAPTER_METHODS]);
	});
});

describe('resolveAdapterCapabilities (R1.2/R1.3)', () => {
	it('un adapter solo-obligatorios no declara ninguna capacidad', () => {
		expect(resolveAdapterCapabilities(makeRequiredOnlyAdapter())).toEqual({
			transactions: false,
			transactionIDs: false,
			distinct: false,
			dropTable: false,
			listColumns: false,
			columnTypeOf: false,
			dropColumn: false,
			migrateTimestamps: false,
			versions: false,
			nativeGeo: false,
			geoCandidates: false,
			dropDatabase: false,
			compoundIndexes: false,
			globalIdentity: false,
		});
	});

	it('un adapter completo declara todas las capacidades', () => {
		expect(resolveAdapterCapabilities(makeFullAdapter())).toEqual({
			transactions: true,
			transactionIDs: true,
			distinct: true,
			dropTable: true,
			listColumns: true,
			columnTypeOf: true,
			dropColumn: true,
			migrateTimestamps: true,
			versions: true,
			nativeGeo: true,
			geoCandidates: true,
			dropDatabase: true,
			compoundIndexes: true,
			globalIdentity: true,
		});
	});

	it('versions exige el par ensureVersionStore + getVersionsTableName (R2.4)', () => {
		const onlyStore = {
			...makeRequiredOnlyAdapter(),
			async ensureVersionStore() {},
		} as DatabaseAdapter;
		const onlyNaming = {
			...makeRequiredOnlyAdapter(),
			getVersionsTableName: (slug: string) => `_${slug}_versions`,
		} as DatabaseAdapter;
		expect(resolveAdapterCapabilities(onlyStore).versions).toBe(false);
		expect(resolveAdapterCapabilities(onlyNaming).versions).toBe(false);
	});

	it('nativeGeo solo se declara con true explícito (R1.3)', () => {
		const flaggy = { ...makeRequiredOnlyAdapter(), nativeGeo: 'yes' } as unknown as DatabaseAdapter;
		expect(resolveAdapterCapabilities(flaggy).nativeGeo).toBe(false);
	});

	it('transactionIDs exige los cuatro métodos de acceso directo (transactions R3)', () => {
		const callbackOnly = {
			...makeRequiredOnlyAdapter(),
			async transaction<T>(fn: (adapter: DatabaseAdapter) => Promise<T>): Promise<T> {
				return fn(callbackOnly as unknown as DatabaseAdapter);
			},
		} as DatabaseAdapter;
		expect(resolveAdapterCapabilities(callbackOnly)).toMatchObject({ transactions: true, transactionIDs: false });
		const noAdapterMethod = {
			...makeFullAdapter(),
			transactionAdapter: undefined,
		} as unknown as DatabaseAdapter;
		expect(resolveAdapterCapabilities(noAdapterMethod).transactionIDs).toBe(false);
	});
});

describe('adapterCapabilities (resueltas una sola vez por instancia)', () => {
	it('devuelve el mismo objeto resuelto para la misma instancia', () => {
		const adapter = makeRequiredOnlyAdapter();
		expect(adapterCapabilities(adapter)).toBe(adapterCapabilities(adapter));
	});

	it('resuelve por instancia: dos adapters no comparten el resultado', () => {
		expect(adapterCapabilities(makeRequiredOnlyAdapter()))
			.not.toBe(adapterCapabilities(makeRequiredOnlyAdapter()));
	});

	it('la resolución es estable aunque el adapter mute después (F2: una sola vez)', () => {
		const adapter = makeRequiredOnlyAdapter() as DatabaseAdapter & { listColumns?: unknown };
		expect(adapterCapabilities(adapter).listColumns).toBe(false);
		adapter.listColumns = async () => [];
		expect(adapterCapabilities(adapter).listColumns).toBe(false);
	});
});

describe('reportAdapterCapabilities (R3.3)', () => {
	it('lista las capacidades opcionales no disponibles', () => {
		const logs: string[] = [];
		reportAdapterCapabilities(makeRequiredOnlyAdapter(), (message) => logs.push(message));
		expect(logs).toHaveLength(1);
		expect(logs[0]).toMatch(/^\[flexicms:db\] adapter: contrato conforme; capacidades opcionales no disponibles: /);
		expect(logs[0]).toContain('transactions');
		expect(logs[0]).toContain('versions');
	});

	it('no reporta nativeGeo: es estrategia de R1.3, no una degradación', () => {
		const logs: string[] = [];
		reportAdapterCapabilities(makeRequiredOnlyAdapter(), (message) => logs.push(message));
		expect(logs[0]).not.toContain('nativeGeo');
	});

	it('un adapter completo reporta todas las capacidades disponibles', () => {
		const logs: string[] = [];
		reportAdapterCapabilities(makeFullAdapter(), (message) => logs.push(message));
		expect(logs[0]).toBe('[flexicms:db] adapter: contrato conforme; todas las capacidades opcionales disponibles');
	});

	it('se emite una sola vez por instancia de adapter', () => {
		const logs: string[] = [];
		const adapter = makeRequiredOnlyAdapter();
		reportAdapterCapabilities(adapter, (message) => logs.push(message));
		reportAdapterCapabilities(adapter, (message) => logs.push(message));
		expect(logs).toHaveLength(1);
	});
});
