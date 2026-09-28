import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { sql, type SQL } from 'drizzle-orm';
import { Pool, type PoolConfig } from 'pg';
import type { DatabaseAdapter, DistinctOptions, GeoBounds, GeoPoint, IDType, ListOptions, Where } from './types';
import type { CollectionField } from '../flexi/types';
import { flattenContainerFields } from '../layout';

export interface PostgresAdapterOptions {
	pool: PoolConfig;
	idType?: IDType;
	push?: boolean;
	transactionOptions?: { isolationLevel?: 'read uncommitted' | 'read committed' | 'repeatable read' | 'serializable' } | false;
}

export const postgresColumnType = (field: CollectionField): string => {
	switch (field.type) {
		case 'text':
		case 'textarea':
		case 'slug':
		case 'email':
		case 'code':
		case 'radio':
			return 'TEXT';
		case 'select':
			return field.hasMany ? 'TEXT[]' : 'TEXT';
		case 'json':
		case 'array':
		case 'blocks':
		case 'richText':
		case 'group':
			return 'JSONB';
		case 'checkbox':
			return 'BOOLEAN';
		case 'number':
			return field.hasMany ? 'DOUBLE PRECISION[]' : 'DOUBLE PRECISION';
		case 'point':
			// point/spec R4: [lng, lat] como DOUBLE PRECISION[] (round-trip directo con
			// la forma de API; ver specs/queries/geo-operators para near/within/intersects).
			return 'DOUBLE PRECISION[]';
		case 'date':
			return 'TIMESTAMPTZ';
		case 'relationship':
			if (Array.isArray(field.relationTo)) return 'JSONB';
			return field.hasMany ? 'TEXT[]' : 'TEXT';
		case 'upload':
			if (Array.isArray(field.relationTo)) return 'JSONB';
			return field.hasMany ? 'TEXT[]' : 'TEXT';
		default:
			throw new Error(`Adaptador Postgres: tipo de campo no implementado todavía: '${field.type}'`);
	}
};

/** Serializa un valor para bind con pg (JSONB no acepta arrays JS crudos; array/spec R4). */
const toParam = (value: unknown): unknown => {
	if (value === undefined) return null;
	if (typeof value === 'object' && value !== null && Object.getPrototypeOf(value) === null) {
		return JSON.stringify(value);
	}
	if (
		Array.isArray(value) &&
		value.length > 0 &&
		value.some((item) => typeof item === 'object' && item !== null && !Array.isArray(item))
	) {
		return JSON.stringify(value);
	}
	return value;
};

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
	typeof value === 'object' &&
	value !== null &&
	!Array.isArray(value) &&
	!(value instanceof Date) &&
	Object.getPrototypeOf(value) === Object.prototype;

const escapeLike = (value: string): string => value.replace(/[\\%_]/g, (m) => `\\${m}`);

function buildOperator(columnName: string, op: string, operand: unknown): SQL {
	const column = sql.identifier(columnName);
	const param = sql.param(toParam(operand));
	switch (op) {
		case 'equals':
			return sql`${column} = ${param}`;
		case 'not_equals':
			return sql`${column} <> ${param}`;
		case 'greater_than':
			return sql`${column} > ${param}`;
		case 'greater_than_equal':
			return sql`${column} >= ${param}`;
		case 'less_than':
			return sql`${column} < ${param}`;
		case 'less_than_equal':
			return sql`${column} <= ${param}`;
		case 'like': {
			const words = String(operand ?? '').trim().split(/\s+/).filter(Boolean);
			if (words.length > 1) {
				const clauses = words.map((w) => sql`${column} ILIKE ${sql.param(`%${escapeLike(w)}%`)}`);
				return sql`(${sql.join(clauses, sql` AND `)})`;
			}
			return sql`${column} ILIKE ${sql.param(`%${escapeLike(String(operand ?? ''))}%`)}`;
		}
		case 'contains':
			return sql`${column} ILIKE ${sql.param(`%${escapeLike(String(operand ?? ''))}%`)}`;
		case 'in': {
			const values = (Array.isArray(operand) ? operand : [operand]).filter((v) => v !== undefined);
			if (values.length === 0) return sql`1 = 0`;
			return sql`${column} IN (${sql.join(values.map((v) => sql.param(toParam(v))), sql`, `)})`;
		}
		case 'not_in': {
			const values = (Array.isArray(operand) ? operand : [operand]).filter((v) => v !== undefined);
			if (values.length === 0) return sql`1 = 1`;
			return sql`${column} NOT IN (${sql.join(values.map((v) => sql.param(toParam(v))), sql`, `)})`;
		}
		case 'exists':
			return operand === false ? sql`${column} IS NULL` : sql`${column} IS NOT NULL`;
		case 'all':
			throw new Error(`Operador 'all' no soportado en el adaptador Postgres`);
		default:
			throw new Error(`Operador desconocido: ${op}`);
	}
}

function buildCondition(columnName: string, value: unknown): SQL | null {
	const column = sql.identifier(columnName);
	if (value === null || value === undefined) return sql`${column} IS NULL`;
	if (!isPlainObject(value)) {
		if (Array.isArray(value)) {
			if (value.length === 0) return sql`1 = 0`;
			return sql`${column} IN (${sql.join(value.map((v) => sql.param(toParam(v))), sql`, `)})`;
		}
		return sql`${column} = ${sql.param(toParam(value))}`;
	}
	const parts: SQL[] = [];
	for (const [op, operand] of Object.entries(value)) {
		parts.push(buildOperator(columnName, op, operand));
	}
	if (parts.length === 0) return null;
	return parts.length === 1 ? parts[0] : sql`(${sql.join(parts, sql` AND `)})`;
}

function buildGroup(where: Where): SQL | undefined {
	const ands: SQL[] = [];

	for (const [key, value] of Object.entries(where)) {
		if (key === 'and' || key === 'or') continue;
		const cond = buildCondition(key, value);
		if (cond) ands.push(cond);
	}

	for (const sub of where.and ?? []) {
		const group = buildGroup(sub);
		if (group) ands.push(sql`(${group})`);
	}

	const ors = (where.or ?? [])
		.map((sub) => buildGroup(sub))
		.filter((g): g is SQL => g !== undefined);
	if (ors.length === 1) ands.push(ors[0]);
	else if (ors.length > 1) ands.push(sql`(${sql.join(ors, sql` OR `)})`);

	return ands.length ? sql.join(ands, sql` AND `) : undefined;
}

function buildWhere(where: Where | undefined): SQL {
	const group = buildGroup(where ?? {});
	return group ? sql` WHERE ${group}` : sql``;
}

const isDev = () => process.env.NODE_ENV !== 'production';

function createAdapter(db: NodePgDatabase, idType: IDType, pushEnabled = true): DatabaseAdapter {
	const idColumnDef = idType === 'serial'
		? sql`SERIAL PRIMARY KEY`
		: sql`UUID DEFAULT gen_random_uuid() PRIMARY KEY`;

	const adapter: DatabaseAdapter = {
		async tableExists(name) {
			const res = await db.execute<{ exists: boolean }>(
				sql`SELECT to_regclass(${name}) IS NOT NULL AS "exists"`,
			);
			return res.rows[0]?.exists ?? false;
		},

		async createTable(name, fields) {
			const columnDefs = [
				sql`${sql.identifier('id')} ${idColumnDef}`,
				...flattenContainerFields(fields).map((f) => sql`${sql.identifier(f.name)} ${sql.raw(postgresColumnType(f))}`),
				sql`${sql.identifier('createdAt')} TIMESTAMPTZ NOT NULL DEFAULT now()`,
				sql`${sql.identifier('updatedAt')} TIMESTAMPTZ NOT NULL DEFAULT now()`,
			];
			await db.execute(
				sql`CREATE TABLE IF NOT EXISTS ${sql.identifier(name)} (${sql.join(columnDefs, sql`, `)})`,
			);
		},

		async dropTable(name) {
			await db.execute(sql`DROP TABLE IF EXISTS ${sql.identifier(name)}`);
		},

		async migrateTimestamps(name) {
			const res = await db.execute<{ column_name: string }>(
				sql`SELECT column_name FROM information_schema.columns WHERE table_name = ${name} AND column_name IN ('created_at', 'updated_at')`,
			);
			const legacy = new Set(res.rows.map((r) => r.column_name));
			const renames: [string, string][] = [
				['created_at', 'createdAt'],
				['updated_at', 'updatedAt'],
			];
			for (const [from, to] of renames) {
				if (!legacy.has(from)) continue;
				await db.execute(
					sql`ALTER TABLE ${sql.identifier(name)} RENAME COLUMN ${sql.identifier(from)} TO ${sql.identifier(to)}`,
				);
			}
			await db.execute(
				sql`ALTER TABLE ${sql.identifier(name)} ADD COLUMN IF NOT EXISTS ${sql.identifier('createdAt')} TIMESTAMPTZ NOT NULL DEFAULT now()`,
			);
			await db.execute(
				sql`ALTER TABLE ${sql.identifier(name)} ADD COLUMN IF NOT EXISTS ${sql.identifier('updatedAt')} TIMESTAMPTZ NOT NULL DEFAULT now()`,
			);
		},

		async ensureColumns(name, fields) {
			for (const field of flattenContainerFields(fields)) {
				await db.execute(
					sql`ALTER TABLE ${sql.identifier(name)} ADD COLUMN IF NOT EXISTS ${sql.identifier(field.name)} ${sql.raw(postgresColumnType(field))}`,
				);
			}
		},

		async ensureIndexes(name, fields) {
			for (const field of flattenContainerFields(fields)) {
				if (field.unique) {
					await db.execute(
						sql`CREATE UNIQUE INDEX IF NOT EXISTS ${sql.identifier(`${name}_${field.name}_idx`)} ON ${sql.identifier(name)} (${sql.identifier(field.name)})`,
					);
				} else if (field.index) {
					await db.execute(
						sql`CREATE INDEX IF NOT EXISTS ${sql.identifier(`${name}_${field.name}_idx`)} ON ${sql.identifier(name)} (${sql.identifier(field.name)})`,
					);
				}
			}
		},

		async list(name, options: ListOptions = {}) {
			// near (geo-operators R4): ORDER BY array_position de los ids ordenados
			// por distancia (reescritura a `in` en la capa API).
			const nearOrderBy = options.near?.ids?.length
				? sql` ORDER BY array_position(${sql.param(options.near.ids.map(String))}::text[], ${sql.identifier('id')}::text)`
				: undefined;
			const orderBy = nearOrderBy
				?? (options.sort?.length
					? sql` ORDER BY ${sql.join(
							options.sort.map(
								(key) =>
									sql`${sql.identifier(key.field)} ${key.direction === 'desc' ? sql`DESC` : sql`ASC`}`,
							),
							sql`, `,
						)}`
					: sql` ORDER BY ${sql.identifier('createdAt')} DESC`);
			const limit = options.limit !== undefined && options.limit > 0 ? sql` LIMIT ${sql.param(options.limit)}` : sql``;
			const offset = options.offset ? sql` OFFSET ${sql.param(options.offset)}` : sql``;
			const columns = options.select?.length
				? sql.join(options.select.map((c) => sql.identifier(c)), sql`, `)
				: sql`*`;
			const res = await db.execute(
				sql`SELECT ${columns} FROM ${sql.identifier(name)}${buildWhere(options.where)}${orderBy}${limit}${offset}`,
			);
			return res.rows as Record<string, unknown>[];
		},

		async distinct(name, field, options: DistinctOptions = {}) {
			// L18 `findDistinct`: `SELECT DISTINCT` sobre la propia columna, con el
			// mismo `where` que el resto de lecturas. El orden solo puede ser por
			// esa columna (`ORDER BY` sobre una expresión DISTINCT would be invalid).
			// Los nulos se excluyen (`IS NOT NULL`) para que `values` y el total
			// sean coherentes: `COUNT(DISTINCT col)` ya los ignora.
			const column = sql.identifier(field);
			const notNull = sql`${column} IS NOT NULL`;
			const where = buildGroup(options.where ?? {});
			const filter = where ? sql` WHERE (${where}) AND ${notNull}` : sql` WHERE ${notNull}`;
			const direction = options.sort?.[0]?.direction === 'desc' ? sql`DESC` : sql`ASC`;
			const limit = options.limit !== undefined && options.limit > 0 ? sql` LIMIT ${sql.param(options.limit)}` : sql``;
			const offset = options.offset ? sql` OFFSET ${sql.param(options.offset)}` : sql``;
			const res = await db.execute(
				sql`SELECT DISTINCT ${column} AS value FROM ${sql.identifier(name)}${filter} ORDER BY ${column} ${direction}${limit}${offset}`,
			);
			const countRes = await db.execute<{ count: string }>(
				sql`SELECT COUNT(DISTINCT ${column}) AS count FROM ${sql.identifier(name)}${filter}`,
			);
			return {
				values: res.rows.map((row) => (row as { value: unknown }).value),
				total: Number(countRes.rows[0]?.count ?? 0),
			};
		},

		async get(name, id, options) {
			const columns = options?.select?.length
				? sql.join(options.select.map((c) => sql.identifier(c)), sql`, `)
				: sql`*`;
			const res = await db.execute(
				sql`SELECT ${columns} FROM ${sql.identifier(name)} WHERE ${sql.identifier('id')} = ${sql.param(id)} LIMIT 1`,
			);
			return (res.rows[0] as Record<string, unknown>) ?? null;
		},

		async count(name, where) {
			const res = await db.execute<{ count: string }>(
				sql`SELECT COUNT(*) AS count FROM ${sql.identifier(name)}${buildWhere(where)}`,
			);
			return Number(res.rows[0]?.count ?? 0);
		},

		async create(name, data) {
			const entries = Object.entries(data);

			const filtered = idType === 'serial' && !('id' in data)
				? entries.filter(([key]) => key !== 'id')
				: entries;

			if (idType === 'uuid' && !('id' in data)) {
				filtered.unshift(['id', crypto.randomUUID()]);
			}

			const keys = sql.join(
				filtered.map(([key]) => sql.identifier(key)),
				sql`, `,
			);
			const values = sql.join(
				filtered.map(([, value]) => sql.param(toParam(value))),
				sql`, `,
			);
			const res = await db.execute(
				sql`INSERT INTO ${sql.identifier(name)} (${keys}) VALUES (${values}) RETURNING *`,
			);
			return res.rows[0] as Record<string, unknown>;
		},

		async update(name, id, data) {
			const updates = Object.entries(data).map(
				([key, value]) => sql`${sql.identifier(key)} = ${sql.param(toParam(value))}`,
			);
			updates.push(sql`${sql.identifier('updatedAt')} = now()`);
			const res = await db.execute(
				sql`UPDATE ${sql.identifier(name)} SET ${sql.join(updates, sql`, `)} WHERE ${sql.identifier('id')} = ${sql.param(id)} RETURNING *`,
			);
			return (res.rows[0] as Record<string, unknown>) ?? null;
		},

		async delete(name, id) {
			const res = await db.execute(
				sql`DELETE FROM ${sql.identifier(name)} WHERE ${sql.identifier('id')} = ${sql.param(id)} RETURNING *`,
			);
			return (res.rows[0] as Record<string, unknown>) ?? null;
		},

		// geo-operators R7: prefilter bbox SQL para near/within/intersects (col[1]=lng,
		// col[2]=lat en PostgreSQL por el subscript 1-based de las arrays).
		async geoCandidates(name, field, bounds) {
			const col = sql.identifier(field);
			const res = await db.execute(
				sql`SELECT ${sql.identifier('id')}, ${col} AS coords FROM ${sql.identifier(name)}
					WHERE ${col} IS NOT NULL
					  AND ${col}[1] >= ${sql.param(bounds.minLng)} AND ${col}[1] <= ${sql.param(bounds.maxLng)}
					  AND ${col}[2] >= ${sql.param(bounds.minLat)} AND ${col}[2] <= ${sql.param(bounds.maxLat)}`,
			);
			return res.rows.map((r) => ({ id: r.id as string | number, point: r.coords as GeoPoint }));
		},
	};

	if (pushEnabled) {
		adapter.listColumns = async (name) => {
			const res = await db.execute<{ column_name: string }>(
				sql`SELECT column_name FROM information_schema.columns WHERE table_name = ${name} ORDER BY ordinal_position`,
			);
			return res.rows.map((r) => r.column_name);
		};
		adapter.dropColumn = async (name, column) => {
			await db.execute(
				sql`ALTER TABLE ${sql.identifier(name)} DROP COLUMN IF EXISTS ${sql.identifier(column)}`,
			);
		};
	}

	return adapter;
}

export function postgresAdapter(options: PostgresAdapterOptions): DatabaseAdapter {
	const idType = options.idType ?? 'uuid';
	const pushEnabled = options.push ?? isDev();
	const transactionsEnabled = options.transactionOptions !== false;
	const drizzleDb = drizzle(new Pool(options.pool));
	const adapter = createAdapter(drizzleDb, idType, pushEnabled);

	if (!transactionsEnabled) return adapter;

	const transactionOptions = options.transactionOptions as
		| { isolationLevel?: 'read uncommitted' | 'read committed' | 'repeatable read' | 'serializable' }
		| undefined;

	return {
		...adapter,

		async transaction<T>(fn: (adapter: DatabaseAdapter) => Promise<T>): Promise<T> {
			const isolationLevel = transactionOptions?.isolationLevel;
			return drizzleDb.transaction(
				async (tx) => {
					const txAdapter = createAdapter(tx, idType, pushEnabled);
					return fn(txAdapter);
				},
				isolationLevel ? { isolationLevel } : undefined,
			);
		},
	};
}