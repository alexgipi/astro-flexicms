import { randomUUID } from 'node:crypto';

import type { CollectionField } from '@flexicms/core/flexi';
import type { DatabaseAdapter, ExistingColumn, ListOptions, SortKey, Where } from '@flexicms/db';

// El paquete no re-exporta los tipos de `distinct`; se derivan del contrato del adapter.
type DistinctOptions = {
	where?: Where;
	sort?: SortKey[];
	limit?: number;
	offset?: number;
};
type DistinctResult = { values: unknown[]; total: number };

/**
 * Orden comparable de valores de columna. El adapter real ordena en la base de
 * datos: fechas por instante, números por magnitud y el resto por texto. El fake
 * comparaba siempre texto y rompía los `sort` por `createdAt`.
 */
function compareValues(a: unknown, b: unknown): number {
	if (a instanceof Date || b instanceof Date) {
		const left = a instanceof Date ? a.getTime() : new Date(String(a ?? 0)).getTime();
		const right = b instanceof Date ? b.getTime() : new Date(String(b ?? 0)).getTime();
		return left === right ? 0 : left < right ? -1 : 1;
	}
	if (typeof a === 'number' && typeof b === 'number') return a === b ? 0 : a < b ? -1 : 1;
	if (typeof a === 'boolean' && typeof b === 'boolean') return Number(a) - Number(b);
	return String(a ?? '').localeCompare(String(b ?? ''));
}

/** Proyección de columnas (`queries/select`): solo las pedidas, con `id` siempre presente. */
function projectRow(row: Record<string, unknown>, select?: string[]): Record<string, unknown> {
	const copy = { ...row };
	if (!select || select.length === 0) return copy;
	const projected: Record<string, unknown> = {};
	if ('id' in copy) projected.id = copy.id;
	for (const column of select) {
		if (column in copy) projected[column] = copy[column];
	}
	return projected;
}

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
			const filter = expected as {
				equals?: unknown; exists?: boolean; in?: unknown[]; not_equals?: unknown; not_in?: unknown[];
				greater_than?: unknown; greater_than_equal?: unknown; less_than?: unknown; less_than_equal?: unknown;
				like?: string; contains?: string; all?: unknown[];
			};
			// `equals: null`/`not_equals: null` casan con null **o ausente**
			// (paridad SQL `IS NULL` / Mongo `{ field: null }` — bugfix
			// 2026-12-11 cubierto por la suite de conformance).
			if (filter.equals !== undefined) {
				const matches = filter.equals === null ? value == null : value === filter.equals;
				if (!matches) return false;
			}
			if (filter.not_equals !== undefined) {
				const excluded = filter.not_equals === null ? value == null : value === filter.not_equals;
				if (excluded) return false;
			}
			if (filter.in !== undefined && !filter.in.includes(value)) return false;
			if (filter.not_in !== undefined && filter.not_in.includes(value)) return false;
			// Comparadores numéricos/fecha (adapter-interface R2.1 — el fake era
			// laxo y los ignoraba; ahora filtra como un adapter conforme para la
			// suite de conformance).
			const comparable = (a: unknown, b: unknown): number | null => {
				if (typeof a === 'number' && typeof b === 'number') return a - b;
				if (a instanceof Date && b instanceof Date) return a.getTime() - b.getTime();
				return null;
			};
			if (filter.greater_than !== undefined) {
				const c = comparable(value, filter.greater_than);
				if (c === null || !(c > 0)) return false;
			}
			if (filter.greater_than_equal !== undefined) {
				const c = comparable(value, filter.greater_than_equal);
				if (c === null || !(c >= 0)) return false;
			}
			if (filter.less_than !== undefined) {
				const c = comparable(value, filter.less_than);
				if (c === null || !(c < 0)) return false;
			}
			if (filter.less_than_equal !== undefined) {
				const c = comparable(value, filter.less_than_equal);
				if (c === null || !(c <= 0)) return false;
			}
			// `like`: multi-palabra AND, insensible (parity con los adapters).
			if (filter.like !== undefined) {
				const words = String(filter.like).trim().split(/\s+/).filter(Boolean);
				const text = String(value ?? '').toLowerCase();
				if (!words.every((word) => text.includes(word.toLowerCase()))) return false;
			}
			// `contains`: subcadena insensible.
			if (filter.contains !== undefined) {
				if (!String(value ?? '').toLowerCase().includes(String(filter.contains).toLowerCase())) return false;
			}
			// `all`: el valor (array) contiene todos los pedidos.
			if (filter.all !== undefined) {
				if (!Array.isArray(value) || !filter.all.every((item) => value.includes(item))) return false;
			}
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
	compoundIndexes = new Map<string, { fields: string[]; unique?: boolean }[]>();

	async ensureCompoundIndexes(name: string, indexes: { fields: string[]; unique?: boolean }[]): Promise<void> {
		const existing = this.compoundIndexes.get(name) ?? [];
		this.compoundIndexes.set(name, [...existing, ...(indexes ?? [])]);
	}
	/** Versions: la tabla de snapshots se crea al vuelo (no-op si ya existe). */
	async ensureVersionStore(name: string): Promise<void> {
		if (!this.tables.has(name)) this.tables.set(name, new Map());
	}

	/** Versions: nombre canónico de la tabla de snapshots (paridad con Postgres/Mongo). */
	getVersionsTableName(slug: string, scope: 'collection' | 'global'): string {
		return scope === 'global' ? `_global_${slug}_versions` : `_${slug}_versions`;
	}

	/**
	 * Tipos declarados por tabla/columna para el diff de cambios de tipo del
	 * push de esquema (migrations R4.5). Sin declaración se infiere 'unknown'
	 * desde la primera fila — suficiente para la poda y sin falsos positivos
	 * porque el diff de tipos solo corre cuando el adapter define `columnTypeOf`.
	 */
	declaredColumnTypes = new Map<string, Map<string, string>>();

	/**
	 * postgres-adapter R10 (`allowIDOnCreate`): el fake expone el mismo atributo
	 * del contrato para que los tests de Local API puedan habilitarlo.
	 */
	allowIDOnCreate?: boolean;

	/**
	 * mongodb-adapter R3.2 (`bulkOperationsSingleTransaction`): igual que
	 * `allowIDOnCreate`, el fake expone el atributo del contrato para los
	 * tests de los bulk de la Local API.
	 */
	bulkOperationsSingleTransaction?: boolean;

	async listColumns(name: string): Promise<ExistingColumn[]> {
		const declared = this.declaredColumnTypes.get(name);
		if (declared) {
			return [...declared.entries()].map(([column, type]) => ({ column, type }));
		}
		const first = this.tables.get(name)?.values().next().value as Record<string, unknown> | undefined;
		return first
			? Object.keys(first).map((column) => ({ column, type: 'unknown' }))
			: [];
	}

	async dropColumn(_name: string, _column: string): Promise<void> {}

	async list(name: string, options: ListOptions = {}): Promise<Record<string, unknown>[]> {
		const rows = [...(this.tables.get(name)?.values() ?? [])].filter((row) => matchesWhere(row, options.where));
		if (options.sort?.length) {
			rows.sort((a, b) => {
				for (const key of options.sort ?? []) {
					const order = compareValues(a[key.field], b[key.field]);
					if (order !== 0) return key.direction === 'asc' ? order : -order;
				}
				return 0;
			});
		}
		const sliced = rows.slice(
			options.offset ?? 0,
			options.limit && options.limit > 0 ? (options.offset ?? 0) + options.limit : undefined,
		);
		return sliced.map((row) => projectRow(row, options.select));
	}

	/** `findDistinct` (L18): valores distintos de una columna con `where` y orden/paginación sobre ella. */
	async distinct(name: string, field: string, options: DistinctOptions = {}): Promise<DistinctResult> {
		const rows = [...(this.tables.get(name)?.values() ?? [])].filter((row) => matchesWhere(row, options.where));
		const seen = new Map<string, unknown>();
		for (const row of rows) {
			const value = row[field] ?? null;
			const key = JSON.stringify(value);
			if (!seen.has(key)) seen.set(key, value);
		}
		const values = [...seen.values()].sort((a, b) => compareValues(a, b));
		if (options.sort?.some((key: SortKey) => key.direction === 'desc')) values.reverse();
		const total = values.length;
		const sliced = values.slice(
			options.offset ?? 0,
			options.limit && options.limit > 0 ? (options.offset ?? 0) + options.limit : undefined,
		);
		return { values: sliced, total };
	}

	async get(name: string, id: string | number, options: { select?: string[] } = {}): Promise<Record<string, unknown> | null> {
		const row = this.tables.get(name)?.get(String(id));
		return row ? projectRow(row, options.select) : null;
	}

	async count(name: string, where?: Where): Promise<number> {
		return [...(this.tables.get(name)?.values() ?? [])].filter((row) => matchesWhere(row, where)).length;
	}

	private activeTransactions = new Map<string, Map<string, Map<string, Record<string, unknown>>>>();

	private snapshotTables(): Map<string, Map<string, Record<string, unknown>>> {
		const snapshot = new Map<string, Map<string, Record<string, unknown>>>();
		for (const [name, table] of this.tables) {
			snapshot.set(name, new Map([...table].map(([id, row]) => [id, structuredClone(row)])));
		}
		return snapshot;
	}

	private takeTransaction(id: string): Map<string, Map<string, Record<string, unknown>>> {
		const snapshot = this.activeTransactions.get(id);
		if (!snapshot) {
			throw new Error(
				`MemoryDatabase: la transacción '${id}' no está activa. Un hook async no awaited no debe propagar req.transactionID (specs/database/transactions R2.4).`,
			);
		}
		this.activeTransactions.delete(id);
		return snapshot;
	}

	/**
	 * transactions R3: acceso directo por ID sobre el mismo mecanismo de
	 * snapshot del callback — una sola fuente de verdad para el fake.
	 */
	async beginTransaction(): Promise<string | null> {
		const id = randomUUID();
		this.activeTransactions.set(id, this.snapshotTables());
		return id;
	}

	async commitTransaction(id: string): Promise<void> {
		this.takeTransaction(id);
	}

	async rollbackTransaction(id: string): Promise<void> {
		this.tables = this.takeTransaction(id);
	}

	transactionAdapter(id: string): DatabaseAdapter {
		if (!this.activeTransactions.has(id)) {
			throw new Error(
				`MemoryDatabase: la transacción '${id}' no está activa. Un hook async no awaited no debe propagar req.transactionID (specs/database/transactions R2.4).`,
			);
		}
		// Las ops corren sobre el mismo store; el rollback restaura el snapshot.
		return this;
	}

	async transaction<T>(fn: (adapter: DatabaseAdapter) => Promise<T>): Promise<T> {
		const id = await this.beginTransaction();
		if (id === null) return fn(this);
		try {
			const result = await fn(this.transactionAdapter(id));
			await this.commitTransaction(id);
			return result;
		} catch (error) {
			await this.rollbackTransaction(id).catch(() => undefined);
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
		for (const idx of (this.compoundIndexes.get(name) ?? [])) {
			if (!idx.unique) continue;
			for (const existing of table.values()) {
				if (idx.fields.every((f) => (existing as Record<string, unknown>)[f] === (row as Record<string, unknown>)[f])) {
					throw new Error(`duplicate key value violates unique constraint (compound: ${idx.fields.join(',')})`);
				}
			}
		}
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
		for (const idx of (this.compoundIndexes.get(name) ?? [])) {
			if (!idx.unique) continue;
			for (const [existingId, existing] of table) {
				if (existingId === String(id)) continue;
				if (idx.fields.every((f) => (existing as Record<string, unknown>)[f] === (row as Record<string, unknown>)[f])) {
					throw new Error(`duplicate key value violates unique constraint (compound: ${idx.fields.join(',')})`);
				}
			}
		}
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
