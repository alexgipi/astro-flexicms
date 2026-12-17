import { Long, MongoClient, type ClientSession, type CollationOptions, type Collection, type Document, type MongoClientOptions, type Sort } from 'mongodb';
import { randomUUID } from 'node:crypto';
import type { DatabaseAdapter, DistinctOptions, ListOptions, Where } from './types';
import type { FieldType, CollectionField } from '@flexicms/core/flexi/types';
import { flattenContainerFields, flattenFieldPaths, mapAtPath } from '@flexicms/core/layout';
import { isGeoJsonPoint, toGeoJsonPoint, toGeoPoint } from '@flexicms/core/geo';
import { customIDType } from '@flexicms/core/custom-id';

/**
 * Tipos BSON numéricos aceptados en los validators para campos `number` y
 * coordenadas GeoJSON: el driver Node serializa los enteros JS como `int32`
 * (no `double`), y escrituras directas pueden traer `long`/`decimal`.
 */
const NUMERIC_BSON_TYPES = ['double', 'int', 'long', 'decimal'] as const;

const fieldBsonType = (type: FieldType): string | readonly string[] => {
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
			return NUMERIC_BSON_TYPES;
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
			coordinates: { bsonType: 'array', minItems: 2, maxItems: 2, items: { bsonType: NUMERIC_BSON_TYPES } },
		},
	};
}

const toJSON = (value: unknown): Record<string, unknown> =>
	JSON.parse(JSON.stringify(value)) as Record<string, unknown>;

/**
 * Serialización tolerante a `BigInt` (mongodb-adapter R3.9): los IDs numéricos
 * que no caben en un double seguro viajan como `BigInt` en los resultados. El
 * roundtrip usa una etiqueta interna `$bigint` (un objeto de una sola key con
 * contenido decimal) para no depender del `toJSON` de `Long`, que degradaría a
 * string con pérdida de tipo.
 */
const toJSONWithBigInt = (value: unknown): Record<string, unknown> =>
	JSON.parse(
		JSON.stringify(value, (_key, v) => (typeof v === 'bigint' ? { $bigint: v.toString() } : v)),
		(_key, v) => {
			if (
				v !== null && typeof v === 'object' && !Array.isArray(v) &&
				Object.keys(v).length === 1 && typeof (v as { $bigint?: unknown }).$bigint === 'string' &&
				/^-?\d+$/.test((v as { $bigint: string }).$bigint)
			) {
				return BigInt((v as { $bigint: string }).$bigint);
			}
			return v;
		},
	) as Record<string, unknown>;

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
	/**
	 * Cadena de conexión canónica (`mongodb://` o `mongodb+srv://`) — spec
	 * `specs/database/mongodb-adapter/` R1.1. Requerida salvo que se inyecte
	 * `client` (tests): sin ninguna de las dos el adapter no se construye.
	 * Se valida al construir — una URL malformada falla con error explícito.
	 */
	url?: string;
	/**
	 * Alias deprecado de `url` (R1.1). Se conserva para no romper configs
	 * existentes; los adapters nuevos deben usar `url`.
	 *
	 * @deprecated usar `url`
	 */
	uri?: string;
	/**
	 * Opciones de conexión del driver (`MongoClientOptions`, R1.2): defaults
	 * sobreescribibles, pasadas tal cual a `new MongoClient`.
	 */
	connectOptions?: MongoClientOptions;
	/**
	 * Nombre de la base de datos (extra propio de FlexiCMS, documentado para
	 * tests; el driver aplica su default si se omite).
	 */
	dbName?: string;
	/**
	 * Cliente inyectado para tests: sustituye a `url`/`connectOptions` y
	 * esquiva la validación de conexión (el consumidor gestiona el ciclo de
	 * vida).
	 */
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
	/**
	 * `bulkOperationsSingleTransaction` (mongodb-adapter R3.2): con `true`,
	 * los bulk update/delete de la Local API procesan cada documento en su
	 * propia transacción en lugar de una compartida all-or-nothing. Útil
	 * contra los límites de tamaño de transacción de DocumentDB y Azure
	 * Cosmos DB. Default `false`.
	 */
	bulkOperationsSingleTransaction?: boolean;
	/**
	 * `allowAdditionalKeys` (mongodb-adapter R3.5): por defecto (`false`) el
	 * adapter elimina de los resultados las claves que no existen en el schema
	 * de FlexiCMS; con `true` se conservan. Advertencia: el access control de
	 * FlexiCMS no aplica a esos datos (responsabilidad del consumidor).
	 */
	allowAdditionalKeys?: boolean;
	/**
	 * `disableFallbackSort` (mongodb-adapter R3.7): con `true` se deshabilita
	 * el sort de fallback (`id` como tiebreaker) al ordenar por campos no
	 * únicos — menos overhead, a costa de un orden no determinista entre
	 * páginas. Default `false` (orden consistente).
	 */
	disableFallbackSort?: boolean;
	/**
	 * `useAlternativeDropDatabase` (mongodb-adapter R3.8): con `true`,
	 * `dropDatabase` se implementa como `deleteMany({})` sobre cada colección
	 * en lugar del comando nativo `dropDatabase`. Sujeto de tests (parity
	 * Payload). Default `false`.
	 */
	useAlternativeDropDatabase?: boolean;
	/**
	 * `useBigIntForNumberIDs` (mongodb-adapter R3.9): con `true`, los IDs
	 * custom de tipo `number` se almacenan como int64 (`Long`) y los IDs que
	 * no caben en un entero seguro de JS se devuelven como `BigInt` — útil
	 * para bases que no soportan `double`/`int32` para IDs. Default `false`.
	 */
	useBigIntForNumberIDs?: boolean;
	/**
	 * `collation` (mongodb-adapter R3.4, Mongo 3.4+): habilita la comparación
	 * de strings con reglas del idioma. Opciones de collation **sin `locale`**
	 * — el locale se inyecta automáticamente desde el locale de la petición
	 * (threading del core) y defaultea a `'en'`. Ejemplo: `{ strength: 3 }`
	 * (comparación por acentos/mayúsculas según nivel). Advertencia: afecta al
	 * orden/sort — probar a fondo antes de producción.
	 */
	collation?: Omit<CollationOptions, 'locale'>;
}

/**
 * Session activa de una transacción (transactions R2.2): las ops del adapter
 * acotado participan de la transacción; si el handle ya no existe, falla con
 * error explícito en lugar de correr fuera de la transacción en silencio.
 */
type SessionOf = () => ClientSession;

/**
 * Opciones de comportamiento de documento propagadas por `mongoAdapter`
 * (mongodb-adapter F3): strip de claves ajenas (R3.5), fallback sort (R3.7) e
 * IDs numéricos como int64/BigInt (R3.9). Compartidas por el adapter base y
 * los acotados a transacción (misma fuente de verdad).
 */
interface MongoDocumentFeatures {
	allowAdditionalKeys: boolean;
	disableFallbackSort: boolean;
	useBigIntForNumberIDs: boolean;
	/**
	 * `collation` (R3.4): opciones de collation sin `locale` — el locale se
	 * inyecta desde el de la petición (threading del core) con default `'en'`.
	 */
	collation: Omit<CollationOptions, 'locale'> | undefined;
}

/**
 * Factoría del adapter Mongo: `getSession` define si las operaciones de datos
 * participan de una transacción activa (threads `{ session }` en cada op).
 */
function createMongoAdapter(
	database: ReturnType<MongoClient['db']>,
	pointFieldPaths: Map<string, Set<string>>,
	orderableRankFields: Map<string, Set<string>>,
	allowedKeys: Map<string, Set<string>>,
	features: MongoDocumentFeatures,
	getSession?: SessionOf,
): DatabaseAdapter {
	const session = (): ClientSession | undefined => getSession?.();
	// default-fields R1.1: colecciones con ID custom (Mongo no tiene SERIAL).
	const customIDCollections = new Map<string, 'text' | 'number'>();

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

	// mongodb-adapter R3.5 (`allowAdditionalKeys`, default `false`): el
	// adapter elimina de los resultados las claves que no existen en el
	// schema (las claves internas de identidad/timestamps se conservan). Solo
	// aplica a nombres con schema registrado (los stores de versions y
	// escrituras directas del consumidor no se tocan).
	const stripAdditional = (name: string, doc: Record<string, unknown>): Record<string, unknown> => {
		if (features.allowAdditionalKeys) return doc;
		const keys = allowedKeys.get(name);
		if (!keys) return doc;
		const out: Record<string, unknown> = {};
		for (const [key, value] of Object.entries(doc)) {
			if (keys.has(key)) out[key] = value;
		}
		return out;
	};

	// mongodb-adapter R3.9 (`useBigIntForNumberIDs`): los IDs custom de tipo
	// `number` se persisten como int64 exacto (`Long`) en lugar de double;
	// en lectura, un `Long` seguro vuelve como `number` y uno que no cabe en
	// un entero seguro como `BigInt` (con la opción) o string (sin ella, el
	// comportamiento del `toJSON` del driver).
	const storedID = (value: unknown): unknown =>
		features.useBigIntForNumberIDs && (typeof value === 'number' || typeof value === 'bigint')
			? Long.fromBigInt(BigInt(value))
			: value;
	const readID = (value: unknown): unknown => {
		if (!(value instanceof Long)) return value;
		const big = value.toBigInt();
		const asNumber = Number(big);
		if (Number.isSafeInteger(asNumber)) return asNumber;
		return features.useBigIntForNumberIDs ? big : value.toString();
	};
	/** Normaliza un documento leído: ID (R3.9), GeoJSON y strip de claves ajenas (R3.5). */
	const readDoc = (name: string, raw: Record<string, unknown> | null): Record<string, unknown> | null => {
		if (!raw) return null;
		const withID = raw.id !== undefined ? { ...raw, id: readID(raw.id) } : raw;
		const serialized = features.useBigIntForNumberIDs ? toJSONWithBigInt(withID) : toJSON(withID);
		return stripAdditional(name, normalizePoint(name, serialized, pointFieldPaths));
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
			const customID = customIDType({ fields });
			if (customID) customIDCollections.set(name, customID);
			else customIDCollections.delete(name);
			const required = ['id'];
			const properties: Record<string, unknown> = {
				// R3.9 (`useBigIntForNumberIDs`): los ids numéricos se persisten
				// como `Long` — con la opción el validator acepta ambos; sin ella
				// el id del adapter es string (UUID).
				id: {
					bsonType: customID === 'number'
						? NUMERIC_BSON_TYPES
						: features.useBigIntForNumberIDs ? ['string', 'int', 'long', 'double'] : 'string',
				},
				createdAt: { bsonType: 'date' },
				updatedAt: { bsonType: 'date' },
			};
			for (const field of flattenContainerFields(fields)) {
				if (field.name === 'id') continue;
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
					field.type === 'json' || field.type === 'array' || field.type === 'blocks' || field.type === 'group' || field.type === 'richText'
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
											? { bsonType: 'array', items: { bsonType: NUMERIC_BSON_TYPES } }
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
			// R3: defaults del doc — createdAt/updatedAt indexados por defecto.
		await collection.createIndex({ createdAt: 1 }, { name: `${name}_createdAt_idx` });
		await collection.createIndex({ updatedAt: 1 }, { name: `${name}_updatedAt_idx` });
		},

		async ensureCompoundIndexes(name, indexes) {
			const collection = database.collection(name);
			for (const idx of indexes ?? []) {
				const key: Record<string, number> = {};
				for (const f of idx.fields) key[f] = 1;
				const indexName = `${name}_${idx.fields.join('_')}_cidx`;
				// Mongo rechaza `unique: null/undefined` ("not convertible to
				// bool"): la opción solo se pasa cuando el índice la declara.
				await collection.createIndex(key, {
					name: indexName,
					...(idx.unique === undefined ? {} : { unique: idx.unique }),
				});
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
					// mongodb-adapter R3.7 (`disableFallbackSort`, default `false`):
					// tiebreaker único para paginación consistente al ordenar por
					// campos no únicos; deshabilitable para priorizar performance.
					if (!features.disableFallbackSort && !options.sort.some((key) => key.field === 'id')) {
						sort.id = 1;
					}
				} else {
					sort.createdAt = -1;
				}
				if (options.sort?.some((key) => orderableRankFields.get(name)?.has(key.field))) {
					cursor.collation({ locale: 'simple' });
				} else if (features.collation) {
					// mongodb-adapter R3.4 (`collation`): comparación de strings
					// por idioma — el locale llega del threading del core
					// (`ListOptions.locale`, locale de la petición) con default
					// 'en'. Advertencia: afecta a orden/sort; los orderable rank
					// mantienen su collation 'simple' (índice dedicado).
					cursor.collation({ locale: options.locale ?? 'en', ...features.collation });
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
			return docs.map((doc) => readDoc(name, doc) as Record<string, unknown>);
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
				.map((value) => readID(value))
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
			return readDoc(name, doc);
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
			// R2.2 (parity postgresAdapter): id pública generada cuando el
			// caller no la trae. La Local API siempre pasa la suya, pero las
			// migraciones (`MigrateUpArgs.db`) y el acceso directo consumen
			// `create` sin id — y el validator la exige como required.
			if (doc.id === undefined && !customIDCollections.has(name)) doc.id = randomUUID();
			doc.id = storedID(doc.id);
			// `null` y `undefined` no viajan: el driver serializa `undefined`
			// como BSON null y los validators ($jsonSchema) lo rechazarían
			// (p. ej. un point ausente inyectado por storedPoints).
			for (const key of Object.keys(doc)) {
				if (doc[key] === null || doc[key] === undefined) delete doc[key];
			}
			const result = await database.collection(name).insertOne(doc, { session: session() });
			return readDoc(name, { _id: result.insertedId, ...doc }) as Record<string, unknown>;
		},

		async update(name, id, data) {
			const updateData: Record<string, unknown> = { ...storedPoints(name, data), updatedAt: new Date() };
			// Ídem create: `undefined` serializa como BSON null (validators).
			for (const key of Object.keys(updateData)) {
				if (updateData[key] === null || updateData[key] === undefined) delete updateData[key];
			}
			const doc = await database.collection(name).findOneAndUpdate(
				{ id },
				{ $set: updateData },
				{ returnDocument: 'after', session: session() },
			);
			return readDoc(name, doc);
		},

		async delete(name, id) {
			const doc = await database.collection(name).findOneAndDelete({ id }, { session: session() });
			return readDoc(name, doc);
		},
	};
}

const MONGO_URL_SCHEME = /^mongodb(\+srv)?:\/\//;

/**
 * Validación de la cadena de conexión (mongodb-adapter R1.1): scheme Mongo
 * + URL parseable. Falla alto al construir el adapter, nunca en la primera
 * operación contra la base.
 */
function parseMongoURL(raw: string): string {
	const url = raw.trim();
	if (!MONGO_URL_SCHEME.test(url)) {
		throw new Error(
			`mongoAdapter: la URL de conexión debe empezar por 'mongodb://' o 'mongodb+srv://' (mongodb-adapter R1.1; recibido: '${url.slice(0, 60)}')`,
		);
	}
	try {
		new URL(url);
	} catch {
		throw new Error(
			`mongoAdapter: URL de conexión malformada (mongodb-adapter R1.1; recibido: '${url.slice(0, 60)}')`,
		);
	}
	return url;
}

/**
 * mongodb-adapter R2.1 — acceso directo: handles nativos del driver por slug.
 * El consumidor trabaja fuera de la Local API bajo su propia responsabilidad
 * (R2.2): sin casting/validación ni access control.
 */
export interface MongoDirectAccess {
	/** Colección nativa de cada slug registrado (nombre interno = slug). */
	collections: Record<string, Collection<Document>>;
	/** Colección nativa de cada global (singleton con `id = slug`). */
	globals: Record<string, Collection<Document>>;
	/** Colección nativa del store de versions de cada slug registrado. */
	versions: Record<string, Collection<Document>>;
}

/** El adapter Mongo con el acceso directo de R2 declarado. */
export type MongoAdapter = DatabaseAdapter & MongoDirectAccess;

/**
 * `compatibilityOptions` (mongodb-adapter R4.1) — settings recomendados para
 * implementaciones compatibles con MongoDB, para esparcir sobre `mongoAdapter`:
 *
 * ```ts
 * import { mongoAdapter, compatibilityOptions } from '@flexicms/db/mongo'
 *
 * export default defineConfig({
 *   db: mongoAdapter({
 *     url: process.env.DATABASE_URL,
 *     ...compatibilityOptions.cosmosdb,
 *   }),
 * })
 * ```
 *
 * Adaptado de Payload (que las define para su adapter Mongoose — desviación
 * principal de esta spec): se omiten las opciones sin sujeto en FlexiCMS —
 * `useJoinAggregations`/`usePipelineInSortLookup` (R3.12/R3.13: los joins aún
 * no existen en el adapter Mongo), `disableIndexHints` (R3.14: FlexiCMS no
 * hint-ea `id` en counts) y `ensureIndexes` (el índice siempre lo crea
 * `ensureSchema`). No soportados oficialmente: pueden quedar gaps.
 *
 * Limitaciones conocidas:
 * - **Azure Cosmos DB** no soporta transacciones que actualicen dos o más
 *   documentos en distintas colecciones (caso común vía hooks de FlexiCMS) —
 *   por eso el preset deshabilita transacciones y activa los bulk por fila.
 * - **DocumentDB** no soporta transacciones — el preset activa los bulk por
 *   fila para datasets grandes.
 */
export const compatibilityOptions = {
	/** Azure Cosmos DB (Mongo compatibility). */
	cosmosdb: {
		bulkOperationsSingleTransaction: true,
		transactionOptions: false,
	},
	/** AWS DocumentDB. */
	documentdb: {
		bulkOperationsSingleTransaction: true,
	},
	/** Google Firestore (Mongo compatibility). */
	firestore: {
		transactionOptions: false,
		useAlternativeDropDatabase: true,
		useBigIntForNumberIDs: true,
	},
} satisfies Record<string, Partial<MongoAdapterOptions>>;

export function mongoAdapter(options: MongoAdapterOptions = {}): MongoAdapter {
	// mongodb-adapter R1.1: `url` canónico, `uri` alias deprecado (warn único
	// para guiar la migración), `client` inyectable para tests. Sin ninguna de
	// las tres no hay conexión posible: error explícito, no default silencioso.
	if (options.uri !== undefined && options.url === undefined) {
		console.warn(
			"[flexicms:db] mongoAdapter: la opción 'uri' está deprecada — usa 'url' (specs/database/mongodb-adapter R1.1)",
		);
	}
	let connectionURL: string | undefined;
	if (options.client === undefined) {
		const rawURL = options.url ?? options.uri ?? '';
		if (rawURL.trim() === '') {
			throw new Error(
				"mongoAdapter: falta la URL de conexión — pasa 'url' (mongodb://…) o inyecta 'client' en tests (mongodb-adapter R1.1)",
			);
		}
		connectionURL = parseMongoURL(rawURL);
	}
	const client = options.client ?? new MongoClient(connectionURL as string, options.connectOptions);
	const database = client.db(options.dbName ?? 'flexicms');
	const pointFieldPaths = new Map<string, Set<string>>();
	const orderableRankFields = new Map<string, Set<string>>();
	// mongodb-adapter R3.5 (`allowAdditionalKeys`, default `false`): claves
	// permitidas por colección — campos del schema (con los inyectados por el
	// core: uploads, `deletedAt` de trash, slugs, `_status`) más la identidad
	// y los timestamps internos del adapter (R2.2).
	const allowedKeys = new Map<string, Set<string>>();
	// mongodb-adapter F3 — comportamiento de documento compartido por el
	// adapter base y los acotados a transacción (misma fuente de verdad).
	const features: MongoDocumentFeatures = {
		allowAdditionalKeys: options.allowAdditionalKeys === true,
		disableFallbackSort: options.disableFallbackSort === true,
		useBigIntForNumberIDs: options.useBigIntForNumberIDs === true,
		collation: options.collation,
	};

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
		const keys = new Set(flattenContainerFields(fields)
			.filter((field) => field.type !== 'join' && field.type !== 'ui')
			.map((field) => field.name));
		keys.add('id');
		keys.add('createdAt');
		keys.add('updatedAt');
		keys.add('_id');
		allowedKeys.set(name, keys);
	};

	// `ensureColumns`/`createTable`/`ensureIndexes` capturan los campos
	// point/orderable; se declaran aquí sobre el adapter base para compartir
	// los maps con la factoría (transactions F3: el adapter acotado hereda el
	// mismo registro).
	const adapter = createMongoAdapter(database, pointFieldPaths, orderableRankFields, allowedKeys, features);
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
	// mongodb-adapter R3.2: la Local API lo consulta en los bulk update/delete
	// para procesar cada documento en su propia transacción.
	adapter.bulkOperationsSingleTransaction = options.bulkOperationsSingleTransaction === true;

	// mongodb-adapter R2 — acceso directo a colecciones nativas: el core
	// registra los nombres canónicos durante `ensureSchema`
	// (`registerDirectAccessNames`) y los proxies resuelven el handle nativo
	// con exactamente el mismo nombre que usa el adapter internamente (R2.2).
	// Sin casting/validación ni access control: responsabilidad del consumidor.
	const directNames = {
		collections: new Map<string, string>(),
		globals: new Map<string, string>(),
		versions: new Map<string, string>(),
	};
	adapter.registerDirectAccessNames = (names) => {
		for (const slug of names.collections ?? []) directNames.collections.set(slug, slug);
		for (const slug of names.globals ?? []) directNames.globals.set(slug, slug);
		for (const version of names.versions ?? []) directNames.versions.set(version.slug, version.name);
	};
	const directProxy = (registry: Map<string, string>, kind: 'collections' | 'globals' | 'versions') =>
		new Proxy({} as Record<string, Collection<Document>>, {
			get(_target, slug) {
				// `then` (await accidental del registry), `toJSON`
				// (JSON.stringify sobre la config/adapter) y symbols no son slugs.
				if (typeof slug !== 'string' || slug === 'then' || slug === 'toJSON') return undefined;
				const name = registry.get(slug);
				if (name === undefined) {
					throw new Error(
						`mongoAdapter: acceso directo '${kind}.${slug}' no registrado — el slug no existe en la config o ensureSchema no ha inicializado el esquema (mongodb-adapter R2.2)`,
					);
				}
				return database.collection(name);
			},
		});
	adapter.collections = directProxy(directNames.collections, 'collections');
	adapter.globals = directProxy(directNames.globals, 'globals');
	adapter.versions = directProxy(directNames.versions, 'versions');

	// mongodb-adapter R3.8 (`useAlternativeDropDatabase`): `dropDatabase` es
	// sujeto de tests (parity `payload.db.dropDatabase()`). El modo
	// alternativo vacía cada colección con `deleteMany({})` en lugar del
	// comando nativo — para entornos que no soportan `dropDatabase`.
	adapter.dropDatabase = async () => {
		if (options.useAlternativeDropDatabase === true) {
			const collections = await database.listCollections({}, { nameOnly: true }).toArray();
			for (const { name } of collections) {
				await database.collection(name).deleteMany({});
			}
			return;
		}
		await database.dropDatabase();
	};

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
		return createMongoAdapter(database, pointFieldPaths, orderableRankFields, allowedKeys, features, () => {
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

	// MongoAdapter: el acceso directo de R2 está declarado en el factory
	// (`collections`/`globals`/`versions` proxies sobre el registro).
	return adapter as MongoAdapter;
}
