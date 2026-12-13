import { createHash } from 'node:crypto';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { sql, type SQL } from 'drizzle-orm';
import { Pool, type PoolClient, type PoolConfig } from 'pg';
import type { DatabaseAdapter, DistinctOptions, GeoBounds, GeoPoint, IDType, ListOptions, Where } from './types';
import type { CollectionField } from '@flexicms/core/flexi/types';
import { flattenContainerFields } from '@flexicms/core/layout';
import { customIDType } from '@flexicms/core/custom-id';

export interface PostgresAdapterOptions {
	pool: PoolConfig;
	idType?: IDType;
	push?: boolean;
	/** Suffix used for separate Versions tables (default `_versions`). */
	versionsSuffix?: string;
	transactionOptions?: { isolationLevel?: 'read uncommitted' | 'read committed' | 'repeatable read' | 'serializable' } | false;
	/**
	 * Directorio de migraciones (spec `specs/database/migrations/` R1.3;
	 * postgres-adapter R3 cerrado en migrations F1). Default: búsqueda en
	 * ubicaciones comunes (`./src/migrations`, `./migrations`, `./dist/migrations`).
	 */
	migrationDir?: string;
	/**
	 * `prodMigrations` (spec `specs/database/migrations/` R5.4): ejecuta las
	 * migraciones pendientes al completar la inicialización, **solo en
	 * producción** (`NODE_ENV=production`). Pensada para servidores
	 * long-running; penaliza los cold starts serverless (documentado en la
	 * spec). Default `false`.
	 */
	prodMigrations?: boolean;
	/**
	 * `allowIDOnCreate` (spec `specs/database/postgres-adapter/` R10): con
	 * `true`, la Local API respeta el `id` recibido en `data` al crear en
	 * lugar de generarlo. Default `false` (el `id` recibido se ignora).
	 */
	allowIDOnCreate?: boolean;
}

export const postgresColumnType = (field: CollectionField): string => {
	// localization/spec R5.3: un campo `localized` persiste un objeto por
	// locale (`{ en: ..., es: ... }`); necesita columna JSONB en PostgreSQL.
	if ((field as CollectionField & { localized?: boolean }).localized === true) return 'JSONB';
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

function toDataParam(
	table: string,
	field: string,
	value: unknown,
	jsonbColumns: Map<string, Set<string>>,
): unknown {
	if (jsonbColumns.get(table)?.has(field) && value !== null && value !== undefined) {
		return JSON.stringify(value) ?? null;
	}
	return toParam(value);
}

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
			// `equals: null`/`not_equals: null` son semántica de comparación con
			// NULL (`x = NULL` nunca casa en SQL) — el runner la usa para el
			// pickup de `flexicms_jobs` (`waitUntil`/`completedAt`/`cancelledAt`).
			if (operand === null || operand === undefined) return sql`${column} IS NULL`;
			return sql`${column} = ${sql.param(toParam(operand))}`;
		case 'not_equals':
			if (operand === null || operand === undefined) return sql`${column} IS NOT NULL`;
			return sql`${column} <> ${sql.param(toParam(operand))}`;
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

function createAdapter(
	db: NodePgDatabase,
	idType: IDType,
	pushEnabled = true,
	versionsSuffix = '_versions',
	jsonbColumns: Map<string, Set<string>> = new Map(),
): DatabaseAdapter {
	const orderableRankColumns = new Map<string, Set<string>>();
	// default-fields R1.1: un override de `id` sustituye a la columna generada.
	const customIDTables = new Map<string, 'text' | 'number'>();
	const idColumnDef = idType === 'serial'
		? sql`SERIAL PRIMARY KEY`
		: sql`UUID DEFAULT gen_random_uuid() PRIMARY KEY`;
	const idColumnDefFor = (fields: CollectionField[]): SQL => {
		const type = customIDType({ fields });
		if (type === 'number') return sql`BIGINT PRIMARY KEY`;
		if (type === 'text') return sql`TEXT PRIMARY KEY`;
		return idColumnDef;
	};
	const registerFields = (table: string, fields: CollectionField[]) => {
		orderableRankColumns.set(table, new Set(flattenContainerFields(fields)
			.filter((field) => (field as CollectionField & { orderableRank?: boolean }).orderableRank === true)
			.map((field) => field.name)));
		jsonbColumns.set(
			table,
			new Set(flattenContainerFields(fields)
				.filter((field) => postgresColumnType(field) === 'JSONB')
				.map((field) => field.name)),
		);
	};

	const adapter: DatabaseAdapter = {
		getVersionsTableName(slug, scope) {
			const prefix = scope === 'global' ? '_global_' : '_';
			return `${prefix}${slug}${versionsSuffix}`;
		},

		async ensureVersionStore(name) {
			jsonbColumns.set(name, new Set(['version', 'createdBy']));
			await db.execute(sql`CREATE TABLE IF NOT EXISTS ${sql.identifier(name)} (
				${sql.identifier('id')} TEXT PRIMARY KEY,
				${sql.identifier('parent')} TEXT NULL,
				${sql.identifier('version')} JSONB NOT NULL,
				${sql.identifier('autosave')} BOOLEAN NOT NULL DEFAULT FALSE,
				${sql.identifier('autosaveRevision')} BIGINT NULL,
				${sql.identifier('autosaveBaseVersionId')} TEXT NULL,
				${sql.identifier('createdBy')} JSONB NULL,
				${sql.identifier('createdAt')} TIMESTAMPTZ NOT NULL DEFAULT now(),
				${sql.identifier('updatedAt')} TIMESTAMPTZ NOT NULL DEFAULT now()
			)`);
			await db.execute(sql`ALTER TABLE ${sql.identifier(name)} ADD COLUMN IF NOT EXISTS ${sql.identifier('autosaveRevision')} BIGINT NULL`);
			await db.execute(sql`ALTER TABLE ${sql.identifier(name)} ADD COLUMN IF NOT EXISTS ${sql.identifier('autosaveBaseVersionId')} TEXT NULL`);
			await db.execute(sql`CREATE INDEX IF NOT EXISTS ${sql.identifier(`${name}_parent_created_at_idx`)} ON ${sql.identifier(name)} (${sql.identifier('parent')}, ${sql.identifier('createdAt')} DESC)`);
		},

		async tableExists(name) {
			const res = await db.execute<{ exists: boolean }>(
				sql`SELECT to_regclass(${name}) IS NOT NULL AS "exists"`,
			);
			return res.rows[0]?.exists ?? false;
		},

		async createTable(name, fields) {
			registerFields(name, fields);
			const customID = customIDType({ fields });
			if (customID) customIDTables.set(name, customID);
			else customIDTables.delete(name);
			// Los campos generados declarados en `fields` son overrides: no se
			// añaden dos veces (default-fields R4).
			const declared = new Set(flattenContainerFields(fields).map((f) => f.name));
			const columnDefs = [
				sql`${sql.identifier('id')} ${idColumnDefFor(fields)}`,
				...flattenContainerFields(fields)
					.filter((f) => !['id', 'createdAt', 'updatedAt'].includes(f.name))
					.map((f) => sql`${sql.identifier(f.name)} ${sql.raw(postgresColumnType(f))}`),
				...(declared.has('createdAt') ? [] : [sql`${sql.identifier('createdAt')} TIMESTAMPTZ NOT NULL DEFAULT now()`]),
				...(declared.has('updatedAt') ? [] : [sql`${sql.identifier('updatedAt')} TIMESTAMPTZ NOT NULL DEFAULT now()`]),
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
			registerFields(name, fields);
			for (const field of flattenContainerFields(fields)) {
				await db.execute(
					sql`ALTER TABLE ${sql.identifier(name)} ADD COLUMN IF NOT EXISTS ${sql.identifier(field.name)} ${sql.raw(postgresColumnType(field))}`,
				);
			}
		},

		async ensureIndexes(name, fields) {
			// También se registra en adapters con `push: false`: ensureSchema llama a
			// este método aunque la tabla ya exista y su schema se gestione externamente.
			registerFields(name, fields);
			for (const field of flattenContainerFields(fields)) {
				const orderableRank = (field as CollectionField & { orderableRank?: boolean }).orderableRank === true;
				const indexName = orderableRank
					? `${name.slice(0, 8)}_${createHash('sha256').update(`${name}\0${field.name}`).digest('hex').slice(0, 32)}_idx`
					: `${name}_${field.name}_idx`;
				const unique = field.unique && !(field.type === 'slug' && field.disableUnique === true);
				if (field.type === 'slug' && field.disableUnique === true) {
					const existing = await db.execute<{ indexdef: string }>(
						sql`SELECT indexdef FROM pg_indexes WHERE schemaname = current_schema() AND tablename = ${name} AND indexname = ${indexName}`,
					);
					if (existing.rows[0]?.indexdef.toLowerCase().includes('create unique index')) {
						// `disableUnique` must also remove indexes left by an older config.
						await db.transaction(async (tx) => {
							await tx.execute(sql`DROP INDEX IF EXISTS ${sql.identifier(indexName)}`);
							if (field.index) {
								await tx.execute(
									sql`CREATE INDEX ${sql.identifier(indexName)} ON ${sql.identifier(name)} (${sql.identifier(field.name)})`,
								);
							}
						});
					}
				}
				if (unique) {
					if (postgresColumnType(field) === 'TEXT') {
						const existing = await db.execute<{ indexdef: string }>(
							sql`SELECT indexdef FROM pg_indexes WHERE schemaname = current_schema() AND tablename = ${name} AND indexname = ${indexName}`,
						);
						const existingDef = existing.rows[0]?.indexdef?.toLowerCase() ?? '';
						const alreadyPartial = existingDef.includes(' where ');
						if (!alreadyPartial) {
							// Migrate the former full unique index: blank drafts should not
							// reserve the empty string, but non-empty values stay unique.
							try {
								await db.transaction(async (tx) => {
									await tx.execute(sql`DROP INDEX IF EXISTS ${sql.identifier(indexName)}`);
									await tx.execute(
										sql`CREATE UNIQUE INDEX IF NOT EXISTS ${sql.identifier(indexName)} ON ${sql.identifier(name)} (${sql.identifier(field.name)}) WHERE ${sql.identifier(field.name)} <> ''`,
									);
								});
							} catch (error) {
								const message = error instanceof Error ? error.message : String(error);
								// Best-effort: no romper la carga admin; dejar traza clara.
								console.warn(`[flexicms] No se pudo crear el índice único parcial "${indexName}" en "${name}": ${message}`);
							}
						}
					} else {
						try {
							await db.execute(
								sql`CREATE UNIQUE INDEX IF NOT EXISTS ${sql.identifier(indexName)} ON ${sql.identifier(name)} (${sql.identifier(field.name)})`,
							);
						} catch (error) {
							const message = error instanceof Error ? error.message : String(error);
							console.warn(`[flexicms] No se pudo crear el índice único "${indexName}" en "${name}": ${message}`);
						}
					}
				} else if (field.index) {
					if (orderableRank) {
						await db.execute(
							sql`CREATE INDEX IF NOT EXISTS ${sql.identifier(`${name}_${field.name}_idx`)} ON ${sql.identifier(name)} (${sql.identifier(field.name)} COLLATE "C")`,
						);
					} else {
						await db.execute(
							sql`CREATE INDEX IF NOT EXISTS ${sql.identifier(`${name}_${field.name}_idx`)} ON ${sql.identifier(name)} (${sql.identifier(field.name)})`,
						);
					}
				}
			}
			// R3: defaults del doc (id es PRIMARY KEY; createdAt/updatedAt indexados).
		await db.execute(sql`CREATE INDEX IF NOT EXISTS ${sql.identifier(name + '_createdAt_idx')} ON ${sql.identifier(name)} (${sql.identifier('createdAt')})`);
		await db.execute(sql`CREATE INDEX IF NOT EXISTS ${sql.identifier(name + '_updatedAt_idx')} ON ${sql.identifier(name)} (${sql.identifier('updatedAt')})`);
		},
		async ensureCompoundIndexes(name, indexes) {
			for (const idx of indexes ?? []) {
				const fields = idx.fields;
				const baseName = `${name}_${fields.join('_')}_cidx`;
				const indexName = baseName.length > 63
					? `${name.slice(0, 8)}_${createHash('sha256').update(`${name}\0${fields.join('\0')}`).digest('hex').slice(0, 32)}_cidx`
					: baseName;
				const columns = sql.join(fields.map((f) => sql.identifier(f)), sql`, `);
				if (idx.unique) {
					await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS ${sql.identifier(indexName)} ON ${sql.identifier(name)} (${columns})`);
				} else {
					await db.execute(sql`CREATE INDEX IF NOT EXISTS ${sql.identifier(indexName)} ON ${sql.identifier(name)} (${columns})`);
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
								(key) => {
									const column = sql.identifier(key.field);
									const direction = key.direction === 'desc' ? sql`DESC` : sql`ASC`;
									return orderableRankColumns.get(name)?.has(key.field)
										? sql`${column} COLLATE "C" ${direction}`
										: sql`${column} ${direction}`;
								},
							),
							sql`, `,
						)}`
					: sql` ORDER BY ${sql.identifier('createdAt')} DESC`);
			const limit = options.limit !== undefined && options.limit > 0 ? sql` LIMIT ${sql.param(options.limit)}` : sql``;
			const offset = options.offset ? sql` OFFSET ${sql.param(options.offset)}` : sql``;
			const columns = options.select?.length
				? sql.join(options.select.map((c: string) => sql.identifier(c)), sql`, `)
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

		async get(name: string, id: any, options: any) {
			const columns = options?.select?.length
				? sql.join(options.select.map((c: string) => sql.identifier(c)), sql`, `)
				: sql`*`;
			const res = await db.execute(
				sql`SELECT ${columns} FROM ${sql.identifier(name)} WHERE ${sql.identifier('id')} = ${sql.param(id)} LIMIT 1`,
			);
			return (res.rows[0] as Record<string, unknown>) ?? null;
		},

		async count(name: string, where: any) {
			const res = await db.execute<{ count: string }>(
				sql`SELECT COUNT(*) AS count FROM ${sql.identifier(name)}${buildWhere(where)}`,
			);
			return Number(res.rows[0]?.count ?? 0);
		},

		async create(name: string, data: Record<string, unknown>) {
			const entries = Object.entries(data);

			const filtered = idType === 'serial' && !('id' in data) && !customIDTables.has(name)
				? entries.filter(([key]) => key !== 'id')
				: entries;

			// Con ID custom el valor lo aporta el usuario o su hook: el adapter
			// no genera UUID (default-fields R1.1).
			if (idType === 'uuid' && !('id' in data) && !customIDTables.has(name)) {
				filtered.unshift(['id', crypto.randomUUID()]);
			}

			const keys = sql.join(
				filtered.map(([key]) => sql.identifier(key)),
				sql`, `,
			);
			const values = sql.join(
				filtered.map(([key, value]) => sql.param(toDataParam(name, key, value, jsonbColumns))),
				sql`, `,
			);
			const res = await db.execute(
				sql`INSERT INTO ${sql.identifier(name)} (${keys}) VALUES (${values}) RETURNING *`,
			);
			return res.rows[0] as Record<string, unknown>;
		},

		async update(name: string, id: any, data: Record<string, unknown>) {
			const updates = Object.entries(data).map(
				([key, value]) => sql`${sql.identifier(key)} = ${sql.param(toDataParam(name, key, value, jsonbColumns))}`,
			);
			updates.push(sql`${sql.identifier('updatedAt')} = now()`);
			const res = await db.execute(
				sql`UPDATE ${sql.identifier(name)} SET ${sql.join(updates, sql`, `)} WHERE ${sql.identifier('id')} = ${sql.param(id)} RETURNING *`,
			);
			return (res.rows[0] as Record<string, unknown>) ?? null;
		},

		async delete(name: string, id: any) {
			const res = await db.execute(
				sql`DELETE FROM ${sql.identifier(name)} WHERE ${sql.identifier('id')} = ${sql.param(id)} RETURNING *`,
			);
			return (res.rows[0] as Record<string, unknown>) ?? null;
		},

		// geo-operators R7: prefilter bbox SQL para near/within/intersects (col[1]=lng,
		// col[2]=lat en PostgreSQL por el subscript 1-based de las arrays).
		async geoCandidates(name: string, field: string, bounds: any) {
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

/**
 * Canoniza el tipo introspectado de `information_schema.columns` al vocabulario
 * de `postgresColumnType`, para que el diff de tipos del push (migrations R4.5)
 * compare manzanas con manzanas: `timestamp with time zone` ↔ `TIMESTAMPTZ`,
 * `ARRAY` + `udt_name` ↔ `TEXT[]`/`DOUBLE PRECISION[]`, `character varying` ↔
 * `TEXT` (conversión binaria compatible). Sin esto, columnas perfectamente
 * vigentes aparecerían como cambios de tipo destructivos (falsos positivos).
 */
function canonicalPgColumn(dataType: string, udtName: string): string {
	if (dataType === 'ARRAY') {
		const element = udtName.startsWith('_') ? udtName.slice(1) : udtName;
		return `${canonicalPgColumn(element, element)}[]`;
	}
	switch (dataType) {
		case 'timestamp with time zone':
			return 'TIMESTAMPTZ';
		case 'timestamp without time zone':
			return 'TIMESTAMP';
		case 'character varying':
		case 'varchar':
			// varchar → text es conversión binaria compatible: mismo canon.
			return 'TEXT';
		case 'double precision':
		case 'float8':
			return 'DOUBLE PRECISION';
		default:
			return dataType.toUpperCase();
	}
}

	if (pushEnabled) {
		adapter.listColumns = async (name: string) => {
			const res = await db.execute<{ column_name: string; data_type: string; udt_name: string }>(
				sql`SELECT column_name, data_type, udt_name FROM information_schema.columns WHERE table_name = ${name} ORDER BY ordinal_position`,
			);
			return res.rows.map((r) => ({ column: r.column_name, type: canonicalPgColumn(r.data_type, r.udt_name) }));
		};
		// migrations R4 (push): fuente única del tipo esperado de cada campo;
		// `syncColumns` la usa para detectar cambios de tipo destructivos
		// (`localized` ↔ simple → TEXT ↔ JSONB).
		adapter.columnTypeOf = (field: CollectionField) => postgresColumnType(field);
		adapter.dropColumn = async (name: string, column: string) => {
			await db.execute(
				sql`ALTER TABLE ${sql.identifier(name)} DROP COLUMN IF EXISTS ${sql.identifier(column)}`,
			);
		};
		// Migración de globals heredados: `id` con el slug + sin `globalType`.
		// Se llama con la tabla vacía (el core ya extrajo la fila legacy), así
		// que reconstruir la PK no pierde datos de otros campos.
		adapter.normalizeGlobalTable = async (name: string) => {
			customIDTables.delete(name);
			let changed = false;
			const columns = await db.execute<{ column_name: string; data_type: string }>(
				sql`SELECT column_name, data_type FROM information_schema.columns WHERE table_name = ${name}`,
			);
			if (!columns.rows.some((column) => column.column_name === 'globalType')) {
				// DDL: Postgres no admite parámetros bind en DEFAULT, literal
				// escapado (el slug viene validado por la config).
				const defaultLiteral = sql.raw(`'${name.replace(/'/g, "''")}'`);
				await db.execute(
					sql`ALTER TABLE ${sql.identifier(name)} ADD COLUMN ${sql.identifier('globalType')} TEXT NOT NULL DEFAULT ${defaultLiteral}`,
				);
				changed = true;
			}
			const wanted = idType === 'serial' ? 'integer' : 'uuid';
			const idColumn = columns.rows.find((column) => column.column_name === 'id');
			const primary = await db.execute<{ conname: string }>(
				sql`SELECT conname FROM pg_constraint WHERE conrelid = ${name}::regclass AND contype = 'p'`,
			);
			if (idColumn && (idColumn.data_type !== wanted || primary.rows.length === 0)) {
				if (primary.rows[0]) {
					await db.execute(
						sql`ALTER TABLE ${sql.identifier(name)} DROP CONSTRAINT ${sql.identifier(primary.rows[0].conname)}`,
					);
				}
				await db.execute(sql`ALTER TABLE ${sql.identifier(name)} DROP COLUMN ${sql.identifier('id')}`);
				await db.execute(
					idType === 'serial'
						? sql`ALTER TABLE ${sql.identifier(name)} ADD COLUMN ${sql.identifier('id')} SERIAL PRIMARY KEY`
						: sql`ALTER TABLE ${sql.identifier(name)} ADD COLUMN ${sql.identifier('id')} UUID DEFAULT gen_random_uuid() PRIMARY KEY`,
				);
				changed = true;
			}
			return changed;
		};
	}

	return adapter;
}

export function postgresAdapter(options: PostgresAdapterOptions): DatabaseAdapter {
	const idType = options.idType ?? 'uuid';
	const pushEnabled = options.push ?? isDev();
	const transactionsEnabled = options.transactionOptions !== false;
	const versionsSuffix = options.versionsSuffix ?? '_versions';
	if (!/^_[A-Za-z0-9_]+$/.test(versionsSuffix)) {
		throw new Error('postgresAdapter: versionsSuffix debe comenzar con "_" y contener solo letras, números o "_"');
	}
	const pool = new Pool(options.pool);
	const drizzleDb = drizzle(pool);
	const jsonbColumns = new Map<string, Set<string>>();
	const adapter = createAdapter(drizzleDb, idType, pushEnabled, versionsSuffix, jsonbColumns);
	// migrations R1.3: la opción viaja en el adapter para que los runners la
	// lean (patrón de atributo del contrato, igual que `nativeGeo`).
	adapter.migrationDir = options.migrationDir;
	// migrations R5.4: la inicialización lee este atributo en producción.
	adapter.prodMigrations = options.prodMigrations === true;
	// postgres-adapter R10 (`allowIDOnCreate`): la Local API lo consulta al
	// crear para respetar un `id` explícito en `data`.
	adapter.allowIDOnCreate = options.allowIDOnCreate === true;

	// transactions R3: registro de transacciones activas (ID → conexión
	// dedicada del pool). Sobre él se implementan el acceso directo
	// (`beginTransaction`/`commitTransaction`/`rollbackTransaction` +
	// `transactionAdapter`) y el callback `transaction(fn)`.
	const activeTransactions = new Map<string, PoolClient>();

	const isolationClause = (() => {
		const isolationLevel = (options.transactionOptions as { isolationLevel?: string } | undefined)?.isolationLevel;
		switch (isolationLevel) {
			case undefined:
				return null;
			case 'read uncommitted':
			case 'read committed':
			case 'repeatable read':
			case 'serializable':
				return `SET TRANSACTION ISOLATION LEVEL ${isolationLevel.toUpperCase()}`;
			default:
				throw new Error(`postgresAdapter: isolationLevel desconocido: ${String(isolationLevel)}`);
		}
	})();

	const closeTransaction = (id: string): PoolClient => {
		const client = activeTransactions.get(id);
		if (!client) throw new Error(`postgresAdapter: la transacción '${id}' no está activa (commit/rollback previo)`);
		activeTransactions.delete(id);
		return client;
	};

	adapter.beginTransaction = async () => {
		if (!transactionsEnabled) return null;
		const client = await pool.connect();
		const id = crypto.randomUUID();
		try {
			await client.query('BEGIN');
			if (isolationClause) await client.query(isolationClause);
		} catch (error) {
			client.release();
			throw error;
		}
		activeTransactions.set(id, client);
		return id;
	};

	adapter.commitTransaction = async (id: string) => {
		const client = closeTransaction(id);
		try {
			await client.query('COMMIT');
		} finally {
			client.release();
		}
	};

	adapter.rollbackTransaction = async (id: string) => {
		const client = closeTransaction(id);
		try {
			await client.query('ROLLBACK');
		} finally {
			client.release();
		}
	};

	adapter.transactionAdapter = (id: string): DatabaseAdapter => {
		const client = activeTransactions.get(id);
		if (!client) {
			// La causa nominal es R2.4: un hook async sin `await` que propagó un
			// `req.transactionID` ya finalizado; también un ID sintético
			// incorrecto (R3.3).
			throw new Error(
				`postgresAdapter: la transacción '${id}' no está activa. Un hook async no awaited no debe propagar req.transactionID (specs/database/transactions R2.4).`,
			);
		}
		return createAdapter(drizzle(client), idType, pushEnabled, versionsSuffix, jsonbColumns);
	};

	if (!transactionsEnabled) return adapter;

	return {
		...adapter,

		// transactions F1: el callback se reimplementa sobre el mismo registro
		// del acceso directo — una sola fuente de verdad para el handle.
		async transaction<T>(fn: (adapter: DatabaseAdapter) => Promise<T>): Promise<T> {
			const id = await adapter.beginTransaction!();
			if (id === null) return fn(adapter);
			try {
				const result = await fn(adapter.transactionAdapter!(id));
				await adapter.commitTransaction!(id);
				return result;
			} catch (error) {
				await adapter.rollbackTransaction!(id).catch(() => undefined);
				throw error;
			}
		},
	};
}
