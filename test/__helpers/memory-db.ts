import { randomUUID } from 'node:crypto';

import type { CollectionField } from '@flexicms/core/flexi';
import type { DatabaseAdapter, ListOptions, Where } from '@flexicms/db';

export function matchesWhere(row: Record<string, unknown>, where?: Where): boolean {
	if (!where) return true;
	for (const [key, expected] of Object.entries(where)) {
		if (key === 'and' && Array.isArray(expected)) {
			if (!(expected as Where[]).every((part) => matchesWhere(row, part))) return false;
			continue;
		}
		if (key === 'or' && Array.isArray(expected)) {
			if (!(expected as Where[]).some((part) => matchesWhere(row, part))) return false;
			continue;
		}
		const value = row[key];
		if (expected && typeof expected === 'object' && !Array.isArray(expected)) {
			const filter = expected as { equals?: unknown; exists?: boolean; not_equals?: unknown; in?: unknown[]; not_in?: unknown[] };
			if (filter.equals !== undefined && value !== filter.equals) return false;
			if (filter.not_equals !== undefined && value === filter.not_equals) return false;
			if (filter.in !== undefined && !filter.in.includes(value)) return false;
			if (filter.not_in !== undefined && filter.not_in.includes(value)) return false;
			if (filter.exists !== undefined) {
				// Mismo criterio que Postgres: `exists` es `IS NULL`/`IS NOT NULL`, así
				// que `null` (p. ej. `deletedAt` tras un restore) cuenta como ausente.
				const present = value !== undefined && value !== null;
				if (present !== filter.exists) return false;
			}
		} else if (Array.isArray(expected)) {
			if (!(expected as unknown[]).includes(value)) return false;
		} else if (value !== expected) {
			return false;
		}
	}
	return true;
}

export class MemoryDatabase implements DatabaseAdapter {
	private tables = new Map<string, Map<string, Record<string, unknown>>>();
	failCreateFor: string | null = null;
	failUpdateFor: string | null = null;
	failDeleteFor: string | null = null;

	async tableExists(name: string): Promise<boolean> { return this.tables.has(name); }

	async createTable(name: string, _fields: CollectionField[]): Promise<void> { this.tables.set(name, new Map()); }

	async ensureColumns(_name: string, _fields: CollectionField[]): Promise<void> {}

	async ensureIndexes(_name: string, _fields: CollectionField[]): Promise<void> {}

	/** Versions: la tabla de snapshots se crea al vuelo (no-op si ya existe). */
	async ensureVersionStore(name: string): Promise<void> {
		if (!this.tables.has(name)) this.tables.set(name, new Map());
	}

	async listColumns(name: string): Promise<string[]> {
		const first = this.tables.get(name)?.values().next().value as Record<string, unknown> | undefined;
		return first ? Object.keys(first) : [];
	}

	async dropColumn(_name: string, _column: string): Promise<void> {}

	async list(name: string, options: ListOptions = {}): Promise<Record<string, unknown>[]> {
		const rows = [...(this.tables.get(name)?.values() ?? [])].filter((row) => matchesWhere(row, options.where));
		if (options.sort?.length) {
			rows.sort((a, b) => {
				for (const key of options.sort ?? []) {
					const order = String(a[key.field] ?? '').localeCompare(String(b[key.field] ?? ''));
					if (order !== 0) return key.direction === 'asc' ? order : -order;
				}
				return 0;
			});
		}
		const sliced = rows.slice(
			options.offset ?? 0,
			options.limit && options.limit > 0 ? (options.offset ?? 0) + options.limit : undefined,
		);
		return sliced.map((row) => ({ ...row }));
	}

	async get(name: string, id: string | number): Promise<Record<string, unknown> | null> {
		const row = this.tables.get(name)?.get(String(id));
		return row ? { ...row } : null;
	}

	async count(name: string, where?: Where): Promise<number> {
		return [...(this.tables.get(name)?.values() ?? [])].filter((row) => matchesWhere(row, where)).length;
	}

	async transaction<T>(fn: (adapter: DatabaseAdapter) => Promise<T>): Promise<T> {
		const snapshot = new Map<string, Map<string, Record<string, unknown>>>();
		for (const [name, table] of this.tables) {
			snapshot.set(name, new Map([...table].map(([id, row]) => [id, structuredClone(row)])));
		}
		try {
			return await fn(this);
		} catch (error) {
			this.tables = snapshot;
			throw error;
		}
	}

	async create(name: string, data: Record<string, unknown>): Promise<Record<string, unknown>> {
		if (this.failCreateFor === name) {
			this.failCreateFor = null;
			throw new Error(`simulated database create failure: ${name}`);
		}
		const table = this.tables.get(name);
		if (!table) throw new Error(`missing table: ${name}`);
		const now = new Date();
		const row: Record<string, unknown> = { ...data, id: data.id ?? randomUUID(), createdAt: now, updatedAt: now };
		table.set(String(row.id), row);
		return { ...row };
	}

	async update(name: string, id: string | number, data: Record<string, unknown>): Promise<Record<string, unknown> | null> {
		if (this.failUpdateFor === name) {
			this.failUpdateFor = null;
			throw new Error(`simulated database update failure: ${name}`);
		}
		const table = this.tables.get(name);
		const current = table?.get(String(id));
		if (!table || !current) return null;
		const row = { ...current, ...data, updatedAt: new Date() };
		table.set(String(id), row);
		return { ...row };
	}

	async delete(name: string, id: string | number): Promise<Record<string, unknown> | null> {
		if (this.failDeleteFor === name) {
			this.failDeleteFor = null;
			throw new Error(`simulated database delete failure: ${name}`);
		}
		const table = this.tables.get(name);
		const row = table?.get(String(id));
		if (!table || !row) return null;
		table.delete(String(id));
		return { ...row };
	}
}
