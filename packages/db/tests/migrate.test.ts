import { describe, expect, it } from 'vitest';
import { runMigrations } from '../src/migrate';
import type { DatabaseAdapter } from '../src/types';

/**
 * adapter-interface F2 — `runMigrations` consume la capacidad `transactions`
 * del resolvedor único (antes: `typeof adapter.transaction === 'function'`
 * disperso).
 */

interface FakeAdapter {
	adapter: DatabaseAdapter;
	calls: string[];
}

function makeAdapter(withTransaction: boolean): FakeAdapter {
	const tables = new Set<string>();
	const rows = new Map<string, Record<string, unknown>[]>();
	const calls: string[] = [];
	const adapter: DatabaseAdapter = {
		async tableExists(name) {
			return tables.has(name);
		},
		async createTable(name) {
			tables.add(name);
			rows.set(name, []);
		},
		async ensureColumns() {},
		async ensureIndexes() {},
		async list(name) {
			return [...(rows.get(name) ?? [])];
		},
		async get() {
			return null;
		},
		async count() {
			return 0;
		},
		async create(name, data) {
			calls.push(`create:${name}`);
			const entry = { ...data, id: String((rows.get(name)?.length ?? 0) + 1) };
			rows.get(name)?.push(entry);
			return entry;
		},
		async update() {
			return null;
		},
		async delete() {
			return null;
		},
		...(withTransaction
			? {
				async transaction<T>(fn: (tx: DatabaseAdapter) => Promise<T>): Promise<T> {
					calls.push('transaction');
					return fn(adapter);
				},
			}
			: {}),
	};
	return { adapter, calls };
}

describe('runMigrations usa el resolvedor de capacidades (R1.2 transactions)', () => {
	it('con transaction declarada, cada migración y su tracking corren dentro de la transacción', async () => {
		const { adapter, calls } = makeAdapter(true);
		const ran: string[] = [];
		const result = await runMigrations({
			adapter,
			migrations: [{ name: '2026_11_26_first', up: async () => { ran.push('first'); } }],
		});

		expect(result).toEqual(['2026_11_26_first']);
		expect(ran).toEqual(['first']);
		// El registro en `_flexicms_migrations` ocurre dentro de `transaction`.
		expect(calls).toEqual(['transaction', 'create:_flexicms_migrations']);
	});

	it('sin transaction (degradación R1.2), la migración se aplica igualmente', async () => {
		const { adapter, calls } = makeAdapter(false);
		const ran: string[] = [];
		const result = await runMigrations({
			adapter,
			migrations: [{ name: '2026_11_26_plain', up: async () => { ran.push('plain'); } }],
		});

		expect(result).toEqual(['2026_11_26_plain']);
		expect(ran).toEqual(['plain']);
		expect(calls).toEqual(['create:_flexicms_migrations']);
	});

	it('no reaplica migraciones ya trackadas', async () => {
		const { adapter } = makeAdapter(true);
		const migration = { name: 'once', up: async () => {} };
		await runMigrations({ adapter, migrations: [migration] });
		const second = await runMigrations({ adapter, migrations: [migration] });
		expect(second).toEqual([]);
	});
});
