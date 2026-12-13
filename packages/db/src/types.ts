import type { GeoPoint, GeoJsonPoint, GeoJsonLineString, GeoJsonPolygon, GeoJsonGeometry, GeoCenter, GeoBounds } from '@flexicms/core/geo';
import type { CollectionField, CollectionIndex } from '@flexicms/core/flexi/types';

export type IDType = 'serial' | 'uuid';

export type Operator =
	| 'equals'
	| 'not_equals'
	| 'greater_than'
	| 'greater_than_equal'
	| 'less_than'
	| 'less_than_equal'
	| 'like'
	| 'contains'
	| 'in'
	| 'not_in'
	| 'all'
	| 'exists'
	| 'near'
	| 'within'
	| 'intersects';

export type FieldValue = string | number | boolean | Date | null;

/** `[lng, lat]` — índice 0 = longitud (constante del campo `point`, punto/spec R4). */
export type { GeoPoint, GeoJsonPoint, GeoJsonLineString, GeoJsonPolygon, GeoJsonGeometry, GeoCenter } from '@flexicms/core/geo';

export interface NearOperand {
	point: GeoCenter;
	/** Grados en postgres (angular great-circle); metros en mongo `2dsphere`. */
	maxDistance?: number;
}

export interface FieldFilter {
	equals?: FieldValue;
	not_equals?: FieldValue;
	greater_than?: FieldValue;
	greater_than_equal?: FieldValue;
	less_than?: FieldValue;
	less_than_equal?: FieldValue;
	like?: string;
	contains?: string;
	in?: FieldValue[];
	not_in?: FieldValue[];
	all?: FieldValue[];
	exists?: boolean;
	/** geo (spec `specs/queries/geo-operators/`): operadores espaciales sobre campos `point`. */
	near?: NearOperand;
	within?: GeoJsonGeometry;
	intersects?: GeoJsonGeometry;
}

export interface Where {
	and?: Where[];
	or?: Where[];
	[key: string]: FieldFilter | FieldValue | FieldValue[] | Where[] | undefined;
}

/**
 * Proyección de campos (`queries/select`). Un valor `true`/`false` actúa sobre el
 * campo; un objeto anidado proyecta las sub-claves de un contenedor `group`,
 * `array` o `blocks` (columna JSONB única): `{ address: { city: true } }`
 * (select R8). El include/exclude se decide **por nivel**: si el nivel tiene
 * alguna hoja `true`, incluye; si no, excluye.
 */
export type SelectType = { [key: string]: boolean | SelectType };
export type PopulateType = Record<string, SelectType>;

export interface SortKey {
	field: string;
	direction: 'asc' | 'desc';
}

/**
 * Orden geo de `near`: `ids` ordenados por distancia (postgres, vía
 * `array_position`) o solo `field` cuando el adaptador ordena nativo (mongo
 * `$nearSphere`). `near` sustituye el sort por defecto (spec geo-operators R4).
 */
export interface NearSort {
	field: string;
	ids?: (string | number)[];
}

export type { GeoBounds } from '@flexicms/core/geo';

export interface GeoCandidate {
	id: string | number;
	point: GeoPoint;
}

export interface ListOptions {
	where?: Where;
	sort?: SortKey[];
	near?: NearSort;
	limit?: number;
	offset?: number;
	pagination?: boolean;
	select?: string[];
	/**
	 * Locale activo de la operación (threading de collation, mongodb-adapter
	 * R3.4): el core lo fija desde la localización cuando la config la declara;
	 * el adapter lo usa como `locale` de collation cuando la opción `collation`
	 * está habilitada (default `'en'`). Adapters sin collation lo ignoran.
	 */
	locale?: string;
}

/** Opciones de `distinct` (local-api L18): `where` + orden/paginación sobre la propia columna. */
export interface DistinctOptions {
	where?: Where;
	sort?: SortKey[];
	limit?: number;
	offset?: number;
}

/** Valores distintos de una columna (`values`) y total de valores distintos (`total`). */
export interface DistinctResult {
	values: unknown[];
	total: number;
}

/**
 * Nombres de los métodos obligatorios del contrato (adapter-interface R1.1).
 * Un adapter sin ellos no es conforme y `defineConfig()` falla con error
 * explícito al registrar el adapter (R3.1).
 */
export type RequiredAdapterMethod =
	| 'tableExists'
	| 'createTable'
	| 'ensureColumns'
	| 'ensureIndexes'
	| 'list'
	| 'get'
	| 'count'
	| 'create'
	| 'update'
	| 'delete';

/**
 * Nombres de los métodos opcionales del contrato (adapter-interface R1.2):
 * cada uno habilita una capacidad con degradación explícita cuando no está
 * implementado (ver el JSDoc de cada método).
 */
export type OptionalAdapterMethod =
	| 'dropTable'
	| 'listColumns'
	| 'columnTypeOf'
	| 'dropColumn'
	| 'migrateTimestamps'
	| 'distinct'
	| 'transaction'
	| 'beginTransaction'
	| 'commitTransaction'
	| 'rollbackTransaction'
	| 'transactionAdapter'
	| 'ensureVersionStore'
	| 'getVersionsTableName'
	| 'registerDirectAccessNames'
	| 'geoCandidates'
	| 'dropDatabase'
	| 'ensureCompoundIndexes'
	| 'normalizeGlobalTable';

/** Miembros opcionales completos de la interface: métodos (R1.2) + flag/atributos (R1.3). */
export type OptionalAdapterMember =
	| OptionalAdapterMethod
	| 'nativeGeo'
	| 'migrationDir'
	| 'prodMigrations'
	| 'allowIDOnCreate'
	| 'bulkOperationsSingleTransaction'
	| 'collections'
	| 'globals'
	| 'versions';

/** Columna/key existente introspectada por el adapter (push de esquema, migrations R4). */
export interface ExistingColumn {
	column: string;
	/** Tipo de columna en el dialecto del adapter (p. ej. `text`, `jsonb` en PostgreSQL). */
	type: string;
}

/**
 * Contrato público de los adapters de base de datos de FlexiCMS
 * (spec `specs/database/adapter-interface/`). Los adapters se registran vía
 * `db` en `defineConfig()` (R3.1) — la factoría (`postgresAdapter`,
 * `mongoAdapter` o una custom) recibe sus opciones específicas y devuelve
 * esta interface; las opciones específicas NO forman parte del contrato.
 *
 * - **R1.1 — Obligatorios:** `tableExists`, `createTable`, `ensureColumns`,
 *   `ensureIndexes`, `list`, `get`, `count`, `create`, `update`, `delete`.
 *   Sin ellos el adapter no es conforme y la inicialización falla con error
 *   explícito.
 * - **R1.2 — Opcionales con degradación explícita:** el resto de métodos; la
 *   operación que los requiere falla con error explícito o degrada de forma
 *   documentada, nunca en silencio.
 * - **R1.3 — Capacidad declarada, no inferida:** flags como `nativeGeo`; las
 *   capacidades nuevas entran por este contrato, no por chequeos `typeof`
 *   dispersos en el core (el resolvedor único vive en `./capabilities`).
 *
 * Garantías semánticas (R2) de un adapter conforme:
 *
 * - **R2.1** Traducción completa de `Where` (`and`/`or` anidados + operadores
 *   de `queries/where-operators`) al motor; los no soportados fallan con error
 *   explícito, no en silencio.
 * - **R2.2** `id: string | number` como identidad pública (independiente de la
 *   clave física, p. ej. `_id` en Mongo) y `createdAt`/`updatedAt` gestionados
 *   por el adapter en create/update.
 * - **R2.3** Geo según `nativeGeo`: nativo (GeoJSON + `2dsphere`) o candidatos
 *   bbox (`geoCandidates`) para la reescritura del core.
 * - **R2.4** Versions con envelopes dedicados (naming de
 *   `getVersionsTableName`, índices de `ensureVersionStore`) cuando se
 *   implementan.
 * - **R2.5** `select`/`populate` con la proyección de `queries/select`.
 */
export interface DatabaseAdapter {
	/** **Obligatorio (R1.1).** ¿Existe la tabla/colección `name`? */
	tableExists(name: string): Promise<boolean>;
	/** **Obligatorio (R1.1).** Crea la tabla/colección para `fields` si no existe (idempotente), con la identidad y timestamps de R2.2. */
	createTable(name: string, fields: CollectionField[]): Promise<void>;
	/**
	 * **Opcional (R1.2).** Elimina la tabla/colección. Sin él, las operaciones
	 * destructivas que lo requieren (`migrate:fresh` y futuras migraciones)
	 * fallan con error explícito.
	 */
	dropTable?(name: string): Promise<void>;
	/** **Obligatorio (R1.1).** Garantiza las columnas/campos de `fields` (idempotente). */
	ensureColumns(name: string, fields: CollectionField[]): Promise<void>;
	/**
	 * **Opcional (R1.2).** Normaliza la tabla de un global a la identidad de
	 * Payload: añade la columna `globalType` si falta y reconstruye la columna
	 * `id` con el `idType` del adapter (los globals legacy usaban el slug como
	 * id). Devuelve `true` si aplicó cambios estructurales (marker anti-mix).
	 * adapters sin DDL (Mongo/memory) no lo necesitan: basta con reinsertar
	 * la fila con un id generado.
	 */
	normalizeGlobalTable?(name: string): Promise<boolean>;
	/** **Obligatorio (R1.1).** Garantiza los índices declarados por `fields` (idempotente). */
	ensureIndexes(name: string, fields: CollectionField[]): Promise<void>;
	/**
	 * **Opcional (R1.2).** Columnas/keys existentes con su tipo (para la poda y,
	 * con `columnTypeOf`, el diff de cambios de tipo del push de esquema —
	 * `localized` ↔ simple, migrations R4). Sin él, la inicialización no poda
	 * columnas huérfanas y el diff de esquema de migraciones no puede comparar
	 * config ↔ DB.
	 */
	listColumns?(name: string): Promise<ExistingColumn[]>;
	/**
	 * **Opcional (R1.2).** Tipo de columna que `ensureColumns` crearía hoy para
	 * `field` (misma fuente de verdad que el adapter). Sin él, el push de
	 * esquema en dev no detecta cambios de tipo destructivos.
	 */
	columnTypeOf?(field: CollectionField): string;
	/** **Opcional (R1.2).** Elimina una columna/key; sin él no hay poda de esquema en la inicialización. */
	dropColumn?(name: string, column: string): Promise<void>;
	/**
	 * **Opcional (R1.2).** Migración 1.x: renombra los timestamps legacy
	 * (`created_at`/`updated_at`) a camelCase (`createdAt`/`updatedAt`) y
	 * garantiza que existan. Idempotente; sin él los timestamps legacy no se
	 * renombran.
	 */
	migrateTimestamps?(name: string): Promise<void>;
	/** **Obligatorio (R1.1).** Lista documentos con `Where` completa (R2.1), sort/limit/offset, `near` y `select` (R2.5). */
	list(name: string, options?: ListOptions): Promise<Record<string, unknown>[]>;
	/**
	 * **Opcional (R1.2).** Valores distintos de una columna (local-api L18
	 * `findDistinct`). Sin él la operación falla con error explícito.
	 */
	distinct?(name: string, field: string, options?: DistinctOptions): Promise<DistinctResult>;
	/** **Obligatorio (R1.1).** Devuelve el documento por su `id` pública (R2.2) o `null`. */
	get(name: string, id: string | number, options?: { select?: string[] }): Promise<Record<string, unknown> | null>;
	/** **Obligatorio (R1.1).** Cuenta documentos que cumplen `Where` (R2.1). */
	count(name: string, where?: Where): Promise<number>;
	/** **Obligatorio (R1.1).** Inserta y devuelve el doc resultante (timestamps de R2.2 gestionados aquí). */
	create(name: string, data: Record<string, unknown>): Promise<Record<string, unknown>>;
	/** **Obligatorio (R1.1).** Actualiza por `id` (actualizando `updatedAt`) y devuelve el doc o `null`. */
	update(name: string, id: string | number, data: Record<string, unknown>): Promise<Record<string, unknown> | null>;
	/** **Obligatorio (R1.1).** Elimina por `id` y devuelve el doc eliminado o `null`. */
	delete(name: string, id: string | number): Promise<Record<string, unknown> | null>;
	/**
	 * **Opcional (R1.2, spec `specs/database/transactions/` R3).** Ejecuta `fn`
	 * con un adapter acotado a la transacción activa, all-or-nothing: commit al
	 * success, rollback al fallo. Sin él no hay atomicidad (la operación corre
	 * sin rollback automático). Reimplementado sobre el registro de
	 * transacciones del adapter (el mismo de `beginTransaction`/…) cuando el
	 * adapter soporta acceso directo por ID.
	 */
	transaction?<T>(fn: (adapter: DatabaseAdapter) => Promise<T>): Promise<T>;
	/**
	 * **Opcional (R1.2, transactions R3.1).** Inicia una transacción y devuelve
	 * su ID, o `null` cuando las transacciones están deshabilitadas
	 * (`transactionOptions: false`, R4.1) o degradadas (MongoDB sin replica
	 * set, R1.2). El ID se comparte vía `req.transactionID` (R2.2) o se
	 * inyecta en una petición sintética (R3.3).
	 */
	beginTransaction?(): Promise<string | null>;
	/**
	 * **Opcional (R1.2, transactions R3.2).** Confirma la transacción `id`;
	 * error explícito si el ID no está activo (commit/rollback previo).
	 */
	commitTransaction?(id: string): Promise<void>;
	/**
	 * **Opcional (R1.2, transactions R3.2).** Descarta la transacción `id`;
	 * error explícito si el ID no está activo.
	 */
	rollbackTransaction?(id: string): Promise<void>;
	/**
	 * **Opcional (R1.2, transactions R2.2/R3).** Adapter acotado a la
	 * transacción activa `id`: las operaciones que ejecuta participan de esa
	 * transacción. Error explícito si el ID no está activo — la causa nominal
	 * es un hook async no awaited que propagó un `req.transactionID` ya
	 * finalizado (R2.4).
	 */
	transactionAdapter?(id: string): DatabaseAdapter;
	/**
	 * **Opcional (R1.2).** Garantiza el envelope de versions dedicado
	 * (R2.4). Sin él (junto con `getVersionsTableName`) la colección/global no
	 * puede declarar `versions`.
	 */
	ensureVersionStore?(name: string): Promise<void>;
	/**
	 * **Opcional (R1.2).** Resuelve el nombre del store de versions
	 * (colección/global), incluidos sufijos específicos del adapter (R2.4).
	 */
	getVersionsTableName?(slug: string, scope: 'collection' | 'global'): string;
	/**
	 * **Flag de capacidad (R1.3).** El adaptador resuelve los operadores geo de
	 * forma nativa (mongo → `2dsphere`/GeoJSON) en lugar de la reescritura en
	 * memoria del core (R2.3).
	 */
	nativeGeo?: boolean;
	/**
	 * **Atributo de configuración (patrón R1.3).** Directorio de migraciones
	 * del adapter, propagado desde la opción `migrationDir` de su factoría
	 * (spec `specs/database/migrations/` R1.3). Los runners de migración lo
	 * leen como fallback cuando `MigrationOptions.migrationDir` no lo trae;
	 * los adapters custom pueden omitirlo (se buscan las ubicaciones comunes
	 * `./src/migrations`, `./migrations`, `./dist/migrations`).
	 */
	migrationDir?: string;
	/**
	 * **Atributo de configuración (patrón R1.3, spec `specs/database/migrations/`
	 * R5.4).** `prodMigrations: true` ejecuta las migraciones pendientes al
	 * completar la inicialización, **solo en producción**. Lo fijan las factorías
	 * (`postgresAdapter`/`mongoAdapter`) desde sus opciones; la inicialización
	 * de FlexiCMS lo consulta — nunca lo infiere.
	 */
	prodMigrations?: boolean;
	/**
	 * **Atributo de configuración (patrón R1.3, spec `specs/database/postgres-adapter/`
	 * R10 / `specs/database/mongodb-adapter/` R3.6).** `allowIDOnCreate: true`
	 * hace que la Local API respete el `id` recibido en `data` al crear en
	 * lugar de generarlo. Lo fijan las factorías (`postgresAdapter`/
	 * `mongoAdapter`) desde sus opciones; default `false` — el `id` recibido
	 * se ignora y se genera uno nuevo.
	 */
	allowIDOnCreate?: boolean;
	/**
	 * **Atributo de configuración (patrón R1.3, spec `specs/database/mongodb-adapter/`
	 * R3.2).** `bulkOperationsSingleTransaction: true` hace que los bulk
	 * update/delete de la Local API procesen cada documento en su propia
	 * transacción en lugar de una compartida — útil contra límites de tamaño
	 * de transacción en DocumentDB/Azure Cosmos DB. Default `false` (una
	 * transacción para todo el bulk, garantía all-or-nothing).
	 */
	bulkOperationsSingleTransaction?: boolean;
	/**
	 * **Opcional (R1.2, spec `specs/database/mongodb-adapter/` R2).** El core
	 * registra aquí los nombres canónicos de las entidades durante
	 * `ensureSchema`: collections/globals por slug (el nombre interno coincide
	 * con el slug) y versions con el nombre completo del store (el sufijo
	 * difiere por scope — ver `getVersionsTableName`). Alimenta los handles
	 * de acceso directo (`collections`/`globals`/`versions`). Sin él no hay
	 * acceso directo nativo.
	 */
	registerDirectAccessNames?(names: {
		collections?: string[];
		globals?: string[];
		versions?: Array<{ slug: string; name: string }>;
	}): void;
	/**
	 * **Atributo de capacidad (patrón R1.3, spec `specs/database/mongodb-adapter/`
	 * R2.1).** Handles nativos del motor por slug (mongo: `Collection` del
	 * driver) para trabajar fuera de la Local API: `flexicms.db.collections`.
	 * El acceso no pasa por casting/validación ni access control —
	 * responsabilidad del consumidor. Los nombres coinciden exactamente con
	 * los que usa el adapter internamente (R2.2); un slug no registrado falla
	 * con error explícito. En el contrato se tipan como `object`; el adapter
	 * concreto los estrecha (mongo: `MongoAdapter.collections` →
	 * `Record<string, Collection>`).
	 */
	collections?: Record<string, object>;
	/**
	 * **Atributo de capacidad (patrón R1.3, mongodb-adapter R2.1).** Igual que
	 * `collections`, para globals (mongo: colección singleton con
	 * `id = slug`).
	 */
	globals?: Record<string, object>;
	/**
	 * **Atributo de capacidad (patrón R1.3, mongodb-adapter R2.1).** Igual que
	 * `collections`, para los stores de versions (mongo: `_<slug>_versions`,
	 * `getVersionsTableName`).
	 */
	versions?: Record<string, object>;
	/**
	 * **Opcional (R1.2).** Candidatos (id + punto) dentro de un bbox —
	 * prefilter SQL para la reescritura geo del core (postgres). Sin él el
	 * core escanea y filtra los puntos en memoria.
	 */
	geoCandidates?(name: string, field: string, bounds: GeoBounds): Promise<GeoCandidate[]>;
	/**
	 * **Opcional (R1.2, spec `specs/database/mongodb-adapter/` R3.8).**
	 * Elimina toda la base de datos (o su equivalente: todos los documentos
	 * de cada colección con `useAlternativeDropDatabase`). Sujeto de **tests**
	 * — parity `payload.db.dropDatabase()`; sin él la operación falla con
	 * error explícito si alguien la invoca.
	 */
	dropDatabase?(): Promise<void>;
	/**
	 * **Opcional (R1.2, spec `specs/database/indexes/` R4.3).** Materializa los
	 * índices compuestos declarados en `indexes` de una colección/global
	 * (`CollectionIndex`), de forma idempotente y con nombre determinista
	 * (PG `${table}_${fields.join('_')}_cidx` con truncado+hash si excede 63
	 * chars; Mongo `createIndex` con `name`). `unique: true` compuesto es un
	 * índice único plano sobre la combinación completa (indexes R4.5). Sin él,
	 * `ensureSchema` emite un warning informativo y omite los índices
	 * declarados — nunca falla en silencio.
	 */
	ensureCompoundIndexes?(name: string, indexes: CollectionIndex[]): Promise<void>;
}
