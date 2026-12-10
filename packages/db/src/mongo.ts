import { MongoClient, type ClientSession, type Sort } from 'mongodb';
import { randomUUID } from 'node:crypto';
import type { DatabaseAdapter, DistinctOptions, ListOptions, Where } from './types';
import type { FieldType, CollectionField } from '@flexicms/core/flexi/types';
import { flattenContainerFields, flattenFieldPaths, mapAtPath } from '@flexicms/core/layout';
import { isGeoJsonPoint, toGeoJsonPoint, toGeoPoint } from '@flexicms/core/geo';

const fieldBsonType = (type: FieldType): string => {
	switch (type) {
		case 'text':
		case 'textarea':
		case 'slug':
		case 'upload':
		case 'email':
		case 'code':
		case 'radio':
		case 'select':
			return 'string';
		case 'checkbox':
			return 'bool';
		case 'number':
			return 'double';
		case 'date':
			return 'date';
		case 'relationship':
			return 'string';
		default:
			throw new Error(`Adaptador Mongo: tipo de campo no implementado todavía: '${type}'`);
	}
};

/** Validator $jsonSchema de un campo `point` (storage GeoJSON, geo-operators R5). */
export function pointValidatorSpec(): Record<string, unknown> {
	return {
		bsonType: 'object',
		required: ['type', 'coordinates'],
		properties: {
			type: { bsonType: 'string' },
			coordinates: { bsonType: 'array', minItems: 2, maxItems: 2, items: { bsonType: 'double' } },
		},
	};
}

const toJSON = (value: unknown): Record<string, unknown> =>
	JSON.parse(JSON.stringify(value)) as Record<string, unknown>;

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
	typeof value === 'object' &&
	value !== null &&
	!Array.isArray(value) &&
	!(value instanceof Date) &&
	Object.getPrototypeOf(value) === Object.prototype;

/**
 * Orden de valores sueltos para `distinct` (los nulos al final, como el
 * `NULLS LAST` por defecto de postgres en `ASC`).
 */
const compareDistinct = (a: unknown, b: unknown): number => {
	const rank = (value: unknown) => (value === null || value === undefined ? 0 : 1);
	const ra = rank(a);
	const rb = rank(b);
	if (ra !== rb) return ra - rb;
	if (ra === 0) return 0;
	if (typeof a === 'number' && typeof b === 'number') return a - b;
	if (typeof a === 'boolean' && typeof b === 'boolean') return Number(a) - Number(b);
	if (a instanceof Date && b instanceof Date) return a.getTime() - b.getTime();
	const sa = String(a);
	const sb = String(b);
	return sa < sb ? -1 : sa > sb ? 1 : 0;
};

const escapeRegex = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const mongoOperator = (op: string, operand: unknown): Record<string, unknown> | null => {
	switch (op) {
		case 'equals':
			return { $eq: operand === undefined ? null : operand };
		case 'not_equals':
			return { $ne: operand === undefined ? null : operand };
		case 'greater_than':
			return { $gt: operand };
		case 'greater_than_equal':
			return { $gte: operand };
		case 'less_than':
			return { $lt: operand };
		case 'less_than_equal':
			return { $lte: operand };
		case 'in':
			return { $in: (Array.isArray(operand) ? operand : [operand]).map((v) => (v === undefined ? null : v)) };
		case 'not_in':
			return { $nin: (Array.isArray(operand) ? operand : [operand]).map((v) => (v === undefined ? null : v)) };
		case 'all':
			return { $all: Array.isArray(operand) ? operand : [operand] };
		case 'exists':
			return { $exists: operand === false ? false : Boolean(operand) };
		case 'like': {
			const words = String(operand ?? '').trim().split(/\s+/).filter(Boolean);
			const regex = words.map((w) => `(?=.*${escapeRegex(w)})`).join('');
			return { $regex: regex, $options: 'i' };
		}
		case 'contains':
			return { $regex: escapeRegex(String(operand ?? '')), $options: 'i' };
		default:
			throw new Error(`Operador desconocido: ${op}`);
	}
};

/** Operadores geo nativos + `equals`/`not_equals` sobre storage GeoJSON (R6). */
const pointOperator = (op: string, operand: unknown): Record<string, unknown> | null => {
	switch (op) {
		case 'near': {
			const near = operand as { point?: unknown; maxDistance?: unknown } | undefined;
			const center = toGeoPoint(near?.point);
			const geo: { $geometry: unknown; $maxDistance?: number } = {
				$geometry: center ? toGeoJsonPoint(center[0], center[1]) : near?.point,
			};
			if (near?.maxDistance !== undefined && typeof near.maxDistance === 'number') geo.$maxDistance = near.maxDistance;
			return { $nearSphere: geo };
		}
		case 'within':
			return { $geoWithin: { $geometry: operand } };
		case 'intersects':
			return { $geoIntersects: { $geometry: operand } };
	}
	if ((op === 'equals' || op === 'not_equals') && Array.isArray(operand)) {
		const c = toGeoPoint(operand);
		if (c) return { [op === 'equals' ? '$eq' : '$ne']: toGeoJsonPoint(c[0], c[1]) };
	}
	return mongoOperator(op, operand);
};

const toFilterCondition = (
	key: string,
	value: unknown,
	pointFields?: Set<string> | null,
): Record<string, unknown> | null => {
	if (value === null || value === undefined) return { [key]: null };
	if (Array.isArray(value)) {
		return { [key]: { $in: value.map((v) => (v === undefined ? null : v)) } };
	}
	if (!isPlainObject(value)) return { [key]: value };
	const expression: Record<string, unknown> = {};
	for (const [op, operand] of Object.entries(value)) {
		const expr = pointFields?.has(key) ? pointOperator(op, operand) : mongoOperator(op, operand);
		if (expr) Object.assign(expression, expr);
	}
	return Object.keys(expression).length ? { [key]: expression } : null;
};

const buildFilter = (where: Where | undefined, pointFields?: Set<string> | null): Record<string, unknown> => {
	const conditions: Record<string, unknown>[] = [];
	for (const [key, value] of Object.entries(where ?? {})) {
		if (key === 'and' || key === 'or') continue;
		const cond = toFilterCondition(key, value, pointFields);
		if (cond) conditions.push(cond);
	}
	for (const sub of where?.and ?? []) {
		const group = buildFilter(sub, pointFields);
		if (Object.keys(group).length) conditions.push(group);
	}
	const ors = (where?.or ?? [])
		.map((sub) => buildFilter(sub, pointFields))
		.filter((f) => Object.keys(f).length > 0);
	if (ors.length === 1) conditions.push(ors[0]);
	else if (ors.length > 1) conditions.push({ $or: ors });

	if (conditions.length === 0) return {};
	if (conditions.length === 1) return conditions[0];
	return { $and: conditions };
};

/** Normaliza en lectura: storage GeoJSON → valor de API `[lng, lat]` (incluye puntos anidados). */
const normalizePoint = (
	name: string,
	doc: Record<string, unknown>,
	pointFieldPaths: Map<string, Set<string>>,
): Record<string, unknown> => {
	const paths = pointFieldPaths.get(name);
	if (!paths) return doc;
	const out = { ...doc };
	for (const path of paths) {
		mapAtPath(out, path, (value) => (isGeoJsonPoint(value) ? value.coordinates : value));
	}
	return out;
};

export interface MongoAdapterOptions {
	uri?: string;
	dbName?: string;
	client?: MongoClient;
	/**
	 * transactions R1.3: objeto de configuración de sesión/transacción o `false`
	 * para deshabilitar las transacciones globalmente (R4.1). Requiere una
	 * conexión a **replica set** (o cluster sharded): sin ella FlexiCMS opera
	 * en modo degradado **sin garantía all-or-nothing** y lo advierte al primer
	 * intento de transacción (R1.2).
	 */
	transactionOptions?: {
		readConcern?: 'local' | 'majority' | 'linearizable' | 'snapshot' | 'available';
		writeConcern?: { w?: number | 'majority'; j?: boolean; wtimeoutMS?: number };
		readPreference?: 'primary' | 'primaryPreferred' | 'secondary' | 'secondaryPreferred' | 'nearest';
		maxCommitTimeMS?: number;
	} | false;
	/**
	 * Directorio de migraciones (spec `specs/database/migrations/` R1.3).
	 * Default: búsqueda en ubicaciones comunes (`./src/migrations`,
	 * `./migrations`, `./dist/migrations`).
	 */
	migrationDir?: string;
	/**
	 * `prodMigrations` (spec `specs/database/migrations/` R5.4): ejecuta las
	 * migraciones pendientes al completar la inicialización, **solo en
	 * producción** (`NODE_ENV=production`). Default `false`.
	 */
	prodMigrations?: boolean;
	/**
	 * `allowIDOnCreate` (spec `specs/database/postgres-adapter/` R10 /
	 * `specs/database/mongodb-adapter/` R3.6): con `true`, la Local API
	 * respeta el `id` recibido en `data` al crear en lugar de generarlo.
	 * Default `false` (el `id` recibido se ignora).
	 */
	allowIDOnCreate?: boolean;
}

/**
 * Session activa de una transacción (transactions R2.2): las ops del adapter
 * acotado participan de la transacción; si el handle ya no existe, falla con
 * error explícito en lugar de correr fuera de la transacción en silencio.
 */
type SessionOf = () => ClientSession;

/**
 * Factoría del adapter Mongo: `getSession` define si las operaciones de datos
 * participan de una transacción activa (threads `{ session }` en cada op).
 */
function createMongoAdapter(
	database: ReturnType<MongoClient['db']>,
	pointFieldPaths: Map<string, Set<string>>,
	orderableRankFields: Map<string, Set<string>>,
	getSession?: SessionOf,
): DatabaseAdapter {
	const session = (): ClientSession | undefined => getSession?.();

	const toStoredPoint = (value: unknown): unknown => {
		if (value === null || value === undefined) return value;
		const c = toGeoPoint(value);
		return c ? toGeoJsonPoint(c[0], c[1]) : value;
	};

	const storedPoints = (name: string, data: Record<string, unknown>): Record<string, unknown> => {
		const paths = pointFieldPaths.get(name);
		if (!paths) return data;
		const out = { ...data };
		for (const path of paths) {
			mapAtPath(out, path, toStoredPoint);
		}
		return out;
	};

	return {
		nativeGeo: true,

		getVersionsTableName(slug, scope) {
			return `_${scope === 'global' ? 'global_' : ''}${slug}_versions`;
		},

		async ensureVersionStore(name) {
			const collection = database.collection(name);
			await collection.createIndex({ id: 1 }, { unique: true });
			await collection.createIndex({ parent: 1, createdAt: -1 });
		},

		async tableExists(name) {
			const collections = await database.listCollections({ name }, { nameOnly: true }).toArray();
			return collections.length > 0;
		},

		async createTable(name, fields) {
			const required = ['id'];
			const properties: Record<string, unknown> = {
				id: { bsonType: 'string' },
				createdAt: { bsonType: 'date' },
				updatedAt: { bsonType: 'date' },
			};
			for (const field of flattenContainerFields(fields)) {
				if (field.required) required.push(field.name);
				const multiString = (field.type === 'relationship' || field.type === 'select') && field.hasMany;
				const multiNumber = field.type === 'number' && field.hasMany;
				const polymorphicRelationship = field.type === 'relationship' && Array.isArray(field.relationTo);
				const polymorphicRefType = (field.type === 'upload' || polymorphicRelationship) && Array.isArray(field.relationTo)
					? {
						bsonType: 'object',
						required: ['relationTo', 'value'],
						properties: { relationTo: { bsonType: 'string' }, value: { bsonType: 'string' } },
					}
					: null;
				properties[field.name] =
					field.type === 'json' || field.type === 'array' || field.type === 'blocks' || field.type === 'group'
						? {}
						: field.type === 'point'
							? pointValidatorSpec()
							: (field.type === 'upload' || field.type === 'relationship') && field.hasMany
								? { bsonType: 'array', items: polymorphicRefType ?? { bsonType: 'string' } }
								: polymorphicRefType
									? polymorphicRefType
									: multiString
										? { bsonType: 'array', items: { bsonType: 'string' } }
										: multiNumber
											? { bsonType: 'array', items: { bsonType: 'double' } }
											: { bsonType: fieldBsonType(field.type) };
			}
			await database.createCollection(name, {
				validator: {
					$jsonSchema: {
						bsonType: 'object',
						required,
						properties,
					},
				},
			});
		},

		async dropTable(name) {
			pointFieldPaths.delete(name);
			orderableRankFields.delete(name);
			await database.collection(name).drop().catch(() => undefined);
		},

		async migrateTimestamps(name) {
			const collection = database.collection(name);
			await collection.updateMany(
				{ $or: [{ created_at: { $exists: true } }, { updated_at: { $exists: true } }] },
				{ $rename: { created_at: 'createdAt', updated_at: 'updatedAt' } },
			);
			const now = new Date();
			await collection.updateMany({ createdAt: { $exists: false } }, { $set: { createdAt: now } });
			await collection.updateMany({ updatedAt: { $exists: false } }, { $set: { updatedAt: now } });
		},

		async ensureColumns() {
			// MongoDB es schema-less: los campos nuevos del config no requieren cambios
		},

		async ensureIndexes(name, fields) {
			const collection = database.collection(name);
			await collection.createIndex({ id: 1 }, { unique: true });
			const seen = new Set<string>();
			for (const field of flattenContainerFields(fields)) {
				const unique = field.unique && !(field.type === 'slug' && field.disableUnique === true);
				if (field.type === 'slug' && field.disableUnique === true) {
					const indexes = await collection.indexes();
					for (const index of indexes) {
						const key = index.key as Record<string, unknown>;
						const entries = Object.entries(key);
						if (
							index.unique === true &&
							entries.length === 1 &&
							entries[0][0] === field.name &&
							entries[0][1] === 1
						) {
							// Remove the single-field unique index left by an older config.
							await collection.dropIndex(index.name!);
						}
					}
				}
				if (unique) {
					const isStringValue =
						field.type === 'text' ||
						field.type === 'textarea' ||
						field.type === 'slug' ||
						field.type === 'email' ||
						field.type === 'code' ||
						field.type === 'radio' ||
						((field.type === 'select' || field.type === 'upload') && !field.hasMany && !Array.isArray(field.relationTo)) ||
						(field.type === 'relationship' && !field.hasMany && !Array.isArray(field.relationTo));
					if (isStringValue) {
						const indexes = await collection.indexes();
						const matchingUniqueIndexes = indexes.filter((index) => {
							const key = index.key as Record<string, unknown>;
						const entries = Object.entries(key);
						return index.unique === true && entries.length === 1 && entries[0][0] === field.name && entries[0][1] === 1;
					});
					const hasNonEmptyIndex = matchingUniqueIndexes.some((index) => {
						const filter = index.partialFilterExpression?.[field.name] as Record<string, unknown> | undefined;
						return filter?.$type === 'string' && filter.$gt === '';
					});
					if (!hasNonEmptyIndex) {
						// Replace the old full unique index so existing databases gain
						// the same blank-value behavior as newly created collections.
						for (const index of matchingUniqueIndexes) {
							await collection.dropIndex(index.name!);
						}
						await collection.createIndex(
							{ [field.name]: 1 },
							{ unique: true, partialFilterExpression: { [field.name]: { $type: 'string', $gt: '' } } },
						);
					}
					seen.add(field.name);
				} else {
					await collection.createIndex({ [field.name]: 1 }, { unique: true });
					seen.add(field.name);
				}
				} else if (field.index) {
					if ((field as CollectionField & { orderableRank?: boolean }).orderableRank === true) {
						await collection.createIndex(
							{ [field.name]: 1 },
							{ name: `${name}_${field.name}_orderable_idx`, collation: { locale: 'simple' } },
						);
					} else {
						await collection.createIndex({ [field.name]: 1 });
					}
					seen.add(field.name);
				}
			}
			for (const { path, field } of flattenFieldPaths(fields)) {
				if (field.type === 'point' && field.index !== false) {
					await collection.createIndex({ [path]: '2dsphere' });
				}
			}
		},

		async listColumns() {
			// MongoDB es schema-less: no hay columnas que listar
			return [];
		},

		async dropColumn() {
			// MongoDB es schema-less: no hay columnas que eliminar
		},

		async list(name, options: ListOptions = {}) {
			const pointFields = pointFieldPaths.get(name) ?? null;
			const cursor = database.collection(name).find(buildFilter(options.where, pointFields), { session: session() });
			if (!options.near) {
				const sort: Record<string, 1 | -1> = {};
				if (options.sort?.length) {
					for (const key of options.sort) sort[key.field] = key.direction === 'desc' ? -1 : 1;
				} else {
					sort.createdAt = -1;
				}
				if (options.sort?.some((key) => orderableRankFields.get(name)?.has(key.field))) {
					cursor.collation({ locale: 'simple' });
				}
				cursor.sort(sort as Sort);
			}
			if (options.offset) cursor.skip(options.offset);
			if (options.limit !== undefined && options.limit > 0) cursor.limit(options.limit);
			if (options.select?.length) {
				const projection: Record<string, 0 | 1> = { _id: 0 };
				for (const col of options.select) projection[col] = 1;
				cursor.project(projection);
			}
			const docs = await cursor.toArray();
			return docs.map((doc) => normalizePoint(name, toJSON(doc), pointFieldPaths));
		},

		async distinct(name, field, options: DistinctOptions = {}) {
			// L18 `findDistinct`: `distinct` nativo (el driver no acepta sort/paging),
			// así que el orden, el `limit`/`offset` y el total se resuelven en memoria
			// replicando el `ORDER BY`/`NULLS LAST` de `SELECT DISTINCT` en postgres.
			const pointFields = pointFieldPaths.get(name) ?? null;
			const raw = await database
				.collection(name)
				.distinct(field, buildFilter(options.where, pointFields), { session: session() });
			const desc = options.sort?.[0]?.direction === 'desc';
			const values = raw
				.filter((value) => value !== null && value !== undefined)
				.map((value) => (value instanceof Date ? value.toISOString() : value))
				.sort((a, b) => (desc ? -compareDistinct(a, b) : compareDistinct(a, b)));
			const offset = options.offset ?? 0;
			const limit = options.limit !== undefined && options.limit > 0 ? options.limit : values.length;
			return { values: values.slice(offset, offset + limit), total: values.length };
		},

		async get(name, id, options) {
			let projection: Record<string, 0 | 1> | undefined;
			if (options?.select?.length) {
				projection = { _id: 0 };
				for (const col of options.select) projection[col] = 1;
			}
			const doc = await database.collection(name).findOne(
				{ id },
				projection ? { projection, session: session() } : { session: session() },
			);
			return doc ? normalizePoint(name, toJSON(doc), pointFieldPaths) : null;
		},

		async count(name, where) {
			const pointFields = pointFieldPaths.get(name) ?? null;
			return database.collection(name).countDocuments(buildFilter(where, pointFields), { session: session() });
		},

		async create(name, data) {
			const now = new Date();
			let doc: Record<string, unknown> = {
				...storedPoints(name, data),
				createdAt: now,
				updatedAt: now,
			};
			for (const key of Object.keys(doc)) {
				if (doc[key] === null) delete doc[key];
			}
			const result = await database.collection(name).insertOne(doc, { session: session() });
			doc = toJSON({ _id: result.insertedId, ...doc });
			return normalizePoint(name, doc, pointFieldPaths);
		},

		async update(name, id, data) {
			const updateData: Record<string, unknown> = { ...storedPoints(name, data), updatedAt: new Date() };
			for (const key of Object.keys(updateData)) {
				if (updateData[key] === null) delete updateData[key];
			}
			const doc = await database.collection(name).findOneAndUpdate(
				{ id },
				{ $set: updateData },
				{ returnDocument: 'after', session: session() },
			);
			return doc ? normalizePoint(name, toJSON(doc), pointFieldPaths) : null;
		},

		async delete(name, id) {
			const doc = await database.collection(name).findOneAndDelete({ id }, { session: session() });
			return doc ? normalizePoint(name, toJSON(doc), pointFieldPaths) : null;
		},
	};
}

export function mongoAdapter(options: MongoAdapterOptions = {}): DatabaseAdapter {
	const client = options.client ?? new MongoClient(options.uri ?? 'mongodb://127.0.0.1:27017');
	const database = client.db(options.dbName ?? 'flexicms');
	const pointFieldPaths = new Map<string, Set<string>>();
	const orderableRankFields = new Map<string, Set<string>>();

	const capturePointFields = (name: string, fields: CollectionField[]): void => {
		const paths = new Set(
			flattenFieldPaths(fields)
				.filter((f) => f.field.type === 'point')
				.map((f) => f.path),
		);
		if (paths.size > 0) pointFieldPaths.set(name, paths);
		orderableRankFields.set(name, new Set(flattenContainerFields(fields)
			.filter((field) => (field as CollectionField & { orderableRank?: boolean }).orderableRank === true)
			.map((field) => field.name)));
	};

	// `ensureColumns`/`createTable`/`ensureIndexes` capturan los campos
	// point/orderable; se declaran aquí sobre el adapter base para compartir
	// los maps con la factoría (transactions F3: el adapter acotado hereda el
	// mismo registro).
	const adapter = createMongoAdapter(database, pointFieldPaths, orderableRankFields);
	const baseCreateTable = adapter.createTable.bind(adapter);
	adapter.createTable = async (name: string, fields: CollectionField[]) => {
		capturePointFields(name, fields);
		await baseCreateTable(name, fields);
	};
	const baseEnsureColumns = adapter.ensureColumns.bind(adapter);
	adapter.ensureColumns = async (name: string, fields: CollectionField[]) => {
		capturePointFields(name, fields);
		await baseEnsureColumns(name, fields);
	};
	const baseEnsureIndexes = adapter.ensureIndexes.bind(adapter);
	adapter.ensureIndexes = async (name: string, fields: CollectionField[]) => {
		capturePointFields(name, fields);
		await baseEnsureIndexes(name, fields);
	};
	// migrations R1.3: la opción viaja en el adapter para que los runners
	// la lean (patrón de atributo del contrato, igual que `nativeGeo`).
	adapter.migrationDir = options.migrationDir;
	// migrations R5.4: la inicialización lee este atributo en producción.
	adapter.prodMigrations = options.prodMigrations === true;
	// postgres-adapter R10 (`allowIDOnCreate`): la Local API lo consulta al
	// crear para respetar un `id` explícito en `data`.
	adapter.allowIDOnCreate = options.allowIDOnCreate === true;

	// transactions R3 — registro de transacciones activas (ID → ClientSession).
	const activeTransactions = new Map<string, ClientSession>();
	const transactionsEnabled = options.transactionOptions !== false;
	const transactionOptions = options.transactionOptions === false ? undefined : options.transactionOptions;

	let replicaSetProbe: Promise<boolean> | null = null;
	let degradedWarned = false;
	const warnDegraded = (): void => {
		if (degradedWarned) return;
		degradedWarned = true;
		console.warn(
			'[flexicms:db] mongoAdapter: sin replica set las transacciones no están disponibles — modo degradado sin garantía all-or-nothing (specs/database/transactions R1.2). Conecta a un replica set para habilitarlas.',
		);
	};
	const supportsTransactions = async (): Promise<boolean> => {
		replicaSetProbe ??= (async () => {
			await client.connect();
			const type =
				(client as unknown as { topology?: { description?: { type?: string } } }).topology?.description?.type ?? '';
			return type.startsWith('ReplicaSet') || type.startsWith('Sharded');
		})();
		return replicaSetProbe;
	};

	const defaultTransactionOptions = transactionOptions
		? {
			...(transactionOptions.readConcern ? { readConcern: { level: transactionOptions.readConcern } } : {}),
			...(transactionOptions.writeConcern ? { writeConcern: transactionOptions.writeConcern } : {}),
			...(transactionOptions.readPreference ? { readPreference: transactionOptions.readPreference } : {}),
			...(transactionOptions.maxCommitTimeMS !== undefined ? { maxCommitTimeMS: transactionOptions.maxCommitTimeMS } : {}),
		}
		: undefined;

	const takeSession = (id: string): ClientSession => {
		const active = activeTransactions.get(id);
		if (!active) throw new Error(`mongoAdapter: la transacción '${id}' no está activa (commit/rollback previo)`);
		activeTransactions.delete(id);
		return active;
	};

	adapter.beginTransaction = async () => {
		if (!transactionsEnabled) return null;
		const supported = await supportsTransactions().catch(() => false);
		if (!supported) {
			warnDegraded();
			return null;
		}
		const session = client.startSession(
			defaultTransactionOptions ? { defaultTransactionOptions } : undefined,
		);
		session.startTransaction(defaultTransactionOptions);
		const id = randomUUID();
		activeTransactions.set(id, session);
		return id;
	};

	adapter.commitTransaction = async (id: string) => {
		const session = takeSession(id);
		try {
			await session.commitTransaction();
		} finally {
			await session.endSession();
		}
	};

	adapter.rollbackTransaction = async (id: string) => {
		const session = takeSession(id);
		try {
			await session.abortTransaction();
		} finally {
			await session.endSession();
		}
	};

	adapter.transactionAdapter = (id: string): DatabaseAdapter => {
		if (!activeTransactions.has(id)) {
			throw new Error(
				`mongoAdapter: la transacción '${id}' no está activa. Un hook async no awaited no debe propagar req.transactionID (specs/database/transactions R2.4).`,
			);
		}
		return createMongoAdapter(database, pointFieldPaths, orderableRankFields, () => {
			const session = activeTransactions.get(id);
			if (!session) throw new Error(`mongoAdapter: la transacción '${id}' terminó durante la operación`);
			return session;
		});
	};

	if (transactionsEnabled) {
		// transactions F1: callback sobre el mismo registro del acceso directo.
		adapter.transaction = async <T>(fn: (scoped: DatabaseAdapter) => Promise<T>): Promise<T> => {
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
		};
	}

	return adapter;
}
