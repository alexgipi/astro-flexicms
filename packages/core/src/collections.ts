import defaultConfig from './flexicms.config';
import type { Collection, CollectionField, FlexiCmsConfig, Global } from './flexi';

let flexicmsConfig: FlexiCmsConfig = defaultConfig;
// Vite may evaluate workspace packages in separate SSR module caches; the active
// app config must still be visible to every copy of the Local API in this process.
const sharedConfigKey = Symbol.for('@flexicms/core/active-config');

function sharedConfigStore(): Record<PropertyKey, unknown> {
	return globalThis as unknown as Record<PropertyKey, unknown>;
}

export function getFlexicmsConfig(): FlexiCmsConfig {
	return (sharedConfigStore()[sharedConfigKey] as FlexiCmsConfig | undefined) ?? flexicmsConfig;
}

export function setFlexicmsConfig(cfg: FlexiCmsConfig): void {
	flexicmsConfig = cfg;
	sharedConfigStore()[sharedConfigKey] = cfg;
}
import {
	getCollection as getCollectionFromConfig,
	getGlobal as getGlobalFromConfig,
	validateConfig as validateConfigFromConfig,
} from './flexi/config-helpers';
import type { DatabaseAdapter, SortKey, Where } from '@flexicms/db';
import { adapterCapabilities, reportAdapterCapabilities } from '@flexicms/db/capabilities';
import {
	classifySchemaChanges,
	confirmDataLoss,
	dropColumnCandidates,
	migrationsApplied,
	recordSchemaPushMarker,
	typeChangeCandidates,
	isInteractiveTTY,
	ttyConfirm,
} from '@flexicms/db/schema-diff';
import { emptyValue } from './casting';
import { populate } from './populate';
import { buildSearchWhere, matchesSearch, SEARCH_TERM_MAX } from './search';
import { DEFAULT_LIMIT, paginationMeta, type PaginationMeta } from './pagination';
import { hasAuth, normalizeAuth } from './auth/fields';
import { injectGlobalSlugFields, injectSlugFields, withEffectiveUnique } from './slug';
import { flattenContainerFields, flattenFieldPaths, type FlattenedField } from './layout';
import { ensureSessionsTable } from './auth/sessions';
import { ensureJobsTable, JOBS_TABLE, ensureJobsStatsTable } from './jobs/table';
import { ensureLocksTable, LOCKS_TABLE } from './locks/table';
import { backfillUsernames } from './auth/usernames';
import { injectUploadFields } from './uploads/runtime';
import { draftsEnabled, injectDraftStatusField } from './versions/status';
import { latestVersionSnapshot, versionsTableName } from './versions/store';
import { injectOrderFields } from './orderable';
import { wrapLocalizedDefaults } from './localization/fields';
import { ensureRowIds } from './row-ids';
import { applyFieldDefaults, type DefaultValueArgs } from './validation';
import { parseSortParam } from './parse-sort';

export { flexicmsConfig };
export type { Collection, Global };

export interface InvalidRelation {
	field: string;
	invalidIds: string[];
	message?: string;
}

function relationOccurrences(data: Record<string, unknown>, path: string): Array<{ value: unknown; siblingData: Record<string, unknown> }> {
	let nodes: Array<{ value: unknown; siblingData: Record<string, unknown> }> = [{ value: data, siblingData: data }];
	const segments = path.split('.');
	for (let index = 0; index < segments.length; index++) {
		const segment = segments[index];
		const next: typeof nodes = [];
		const visit = (value: unknown) => {
			if (Array.isArray(value)) {
				for (const item of value) visit(item);
				return;
			}
			if (!value || typeof value !== 'object') return;
			const parent = value as Record<string, unknown>;
			if (Object.hasOwn(parent, segment)) next.push({ value: parent[segment], siblingData: parent });
		};
		for (const node of nodes) visit(node.value);
		nodes = next;
		if (index === segments.length - 1) break;
	}
	return nodes;
}

export async function findInvalidRelations(
	owner: { slug: string; fields: CollectionField[] },
	data: Record<string, unknown>,
	db: DatabaseAdapter = getDb(),
): Promise<InvalidRelation[]> {
	const problems: InvalidRelation[] = [];
	const relationFields = flattenFieldPaths(owner.fields).filter(({ field }) => field.type === 'relationship');

	for (const { path, field } of relationFields) {
		for (const occurrence of relationOccurrences(data, path)) {
			const raw = occurrence.value;
			if (raw === null || raw === undefined) {
				// `null`/ausente es "sin referencias": válido en single (`string | null`,
				// relationship R1.2) y en hasMany (array vacío, que la BD persiste como null).
				continue;
			}
			const isMany = field.hasMany === true;
			if (isMany !== Array.isArray(raw)) {
				problems.push({ field: path, invalidIds: [], message: isMany ? 'hasMany requiere un array de IDs' : 'una relación single requiere un ID u objeto' });
				continue;
			}
			const polymorphic = Array.isArray(field.relationTo);
			const allowedTargets: readonly string[] = Array.isArray(field.relationTo)
				? field.relationTo
				: typeof field.relationTo === 'string' ? [field.relationTo] : [];
			const refs: Array<{ relationTo: string; id: string | number }> = [];
			const values = isMany ? raw as unknown[] : [raw];
			let malformed = false;
			for (const value of values) {
				let target: unknown = field.relationTo;
				let id: unknown = value;
				if (polymorphic) {
					if (!value || typeof value !== 'object' || Array.isArray(value)) {
						malformed = true;
						continue;
					}
					const ref = value as Record<string, unknown>;
					target = ref.relationTo;
					id = ref.value;
				}
				const validID = (typeof id === 'string' && id.trim() !== '') ||
					(typeof id === 'number' && Number.isFinite(id));
				if (typeof target !== 'string' || !allowedTargets.includes(target) || !validID) {
					malformed = true;
					continue;
				}
				refs.push({ relationTo: target, id: id as string | number });
			}
			if (malformed) {
				problems.push({ field: path, invalidIds: [], message: 'la referencia debe tener un destino permitido y un ID válido (string o número)' });
			}
			const byTarget = new Map<string, Set<string | number>>();
			for (const ref of refs) {
				if (!byTarget.has(ref.relationTo)) byTarget.set(ref.relationTo, new Set());
				byTarget.get(ref.relationTo)!.add(ref.id);
			}
			for (const [target, ids] of byTarget) {
				const rows = await db.list(target, { where: { id: [...ids] } });
				const found = new Set(rows.map((row) => String(row.id)));
				const invalidIds = [...ids].filter((id) => !found.has(String(id))).map(String);
				if (invalidIds.length) problems.push({ field: path, invalidIds });
			}
		}
	}
	return problems;
}

export const getCollection = (slug: string, config: FlexiCmsConfig = getFlexicmsConfig()): Collection | undefined => {
	const collection = getCollectionFromConfig(config, slug);
	if (!collection) return undefined;
	return injectOrderFields(injectDraftStatusField(
		injectUploadFields({ ...collection, fields: injectSlugFields(collection) }),
		'collection',
		config,
	), config);
};

export const getGlobal = (slug: string): Global | undefined => {
	const global = getGlobalFromConfig(getFlexicmsConfig(), slug);
	const config = getFlexicmsConfig();
	return global ? injectDraftStatusField(global, 'global', config) : undefined;
};

/**
 * Colección con `auth` que autentica el Admin Panel (R1):
 * `admin.user` si está definido, si no la primera colección con `auth`.
 */
export const getAdminUserCollection = (config: FlexiCmsConfig = getFlexicmsConfig()): Collection | undefined => {
	const slug =
		config?.admin?.user ?? config?.collections?.find((c: any) => c?.auth)?.slug;
	return slug ? getCollection(slug, config) : undefined;
};

export const validateConfig = (): string[] => validateConfigFromConfig(getFlexicmsConfig());

export function getDb(config: FlexiCmsConfig = getFlexicmsConfig()): DatabaseAdapter {
	return config.db;
}

export interface ListCollectionResult extends PaginationMeta {
	docs: Record<string, unknown>[];
}

export async function listCollection(
	collection: Collection,
	options: { page?: number; limit?: number; search?: string; where?: Where; sort?: SortKey[]; clampPage?: boolean; draft?: boolean; trash?: boolean } = {},
): Promise<ListCollectionResult> {
	const page = options.page ?? 1;
	const limit = options.limit ?? DEFAULT_LIMIT;
	const clampPage = options.clampPage ?? true;

	await ensureSchema();

	const readDrafts = options.draft === true && draftsEnabled(collection, 'collection');
	let where = options.where;
	if (collection.trash && options.trash !== true) {
		const trashFilter = { deletedAt: { exists: false } };
		where = where && Object.keys(where).length > 0 ? { and: [where, trashFilter] } : trashFilter;
	}
	const searchRaw = options.search;
	const draftSearchTerm = readDrafts && searchRaw !== undefined && searchRaw.trim() !== ''
		? searchRaw.trim().slice(0, SEARCH_TERM_MAX)
		: null;
	if (searchRaw !== undefined && searchRaw.trim() !== '' && !readDrafts) {
		const term = searchRaw.trim().slice(0, SEARCH_TERM_MAX);
		const searchWhere = buildSearchWhere(collection, term);
		where = where && Object.keys(where).length > 0 ? { and: [where, searchWhere] } : searchWhere;
	}

	let defaultSort: SortKey[] | undefined;
	if (collection.defaultSort) {
		const parsed = parseSortParam(collection.defaultSort.split(','));
		if (!('error' in parsed)) defaultSort = parsed.sort;
	}
	const sortSpec = options.sort?.length ? options.sort : defaultSort ?? (collection.orderable
		? [{ field: '_order', direction: 'asc' }, { field: 'id', direction: 'asc' }]
		: [{ field: 'createdAt', direction: 'desc' }]);

	let totalDocs: number;
	let totalPages: number;
	let effectivePage: number;
	let rows: Record<string, unknown>[];

	if (readDrafts && draftSearchTerm) {
		const allRows = await getDb().list(collection.slug, { where, sort: sortSpec, limit: 0, offset: 0 });
		const overlaid = await Promise.all(allRows.map(async (row) =>
			await latestVersionSnapshot(getDb(), collection, 'collection', row.id as string | number) ?? row,
		));
		const filtered = overlaid.filter((r) => matchesSearch(collection, r, draftSearchTerm));
		totalDocs = filtered.length;
		totalPages = totalDocs === 0 ? 0 : Math.ceil(totalDocs / limit);
		effectivePage = clampPage ? Math.min(page, Math.max(1, totalPages)) : page;
		rows = filtered.slice((effectivePage - 1) * limit, effectivePage * limit);
	} else {
		totalDocs = await getDb().count(collection.slug, where);
		totalPages = totalDocs === 0 ? 0 : Math.ceil(totalDocs / limit);
		effectivePage = clampPage ? Math.min(page, Math.max(1, totalPages)) : page;
		rows = await getDb().list(collection.slug, {
			sort: sortSpec,
			where,
			limit,
			offset: (effectivePage - 1) * limit,
		});
	}

	const visibleRows = readDrafts && !(readDrafts && draftSearchTerm)
		? await Promise.all(rows.map(async (row) =>
			await latestVersionSnapshot(getDb(), collection, 'collection', row.id as string | number) ?? row,
		))
		: rows;
	const config = getFlexicmsConfig();
	const docs = await populate(collection, visibleRows, config.defaultDepth ?? 2, {}, getDb(config), config);

	return {
		docs,
		...paginationMeta(totalDocs, effectivePage, limit),
	};
}

let usernamesBackfilled = false;

/**
 * Campos efectivos de esquema/BD de una colección o global: layout expandido,
 * sin los campos sin persistencia (`ui`) ni los virtuales (`join`), y con
 * `unique` ya resuelto según `disableUnique` de los slugs (slug/spec R2).
 */
function schemaFields(fields: readonly CollectionField[]): FlattenedField[] {
	return flattenContainerFields(fields)
		.filter((f) => !['join', 'ui'].includes(f.type))
		.map((f) => withEffectiveUnique(f));
}

/**
 * Campos efectivos de esquema de una colección — el mismo pipeline que
 * `ensureSchema` (uploads inyectados, `deletedAt` de trash, slugs, `_status`
 * de drafts, `_order` de orderable, poda de `join`/`ui`). Fuente única para
 * el diff de `migrate:create` (spec migrations R2.2, F4): lo que el generador
 * emite es exactamente lo que el push crearía.
 */
export function collectionSchemaFields(collection: Collection, config: FlexiCmsConfig): FlattenedField[] {
	const uploadCollection = injectUploadFields(collection);
	// default-fields R1: el override de `deletedAt` (date) sustituye al campo
	// inyectado por trash; el valor sigue siendo gestionado por delete/restore.
	const declaresDeletedAt = flattenContainerFields(uploadCollection.fields).some((field) => field.name === 'deletedAt');
	const withTrash = collection.trash && !declaresDeletedAt
		? { ...uploadCollection, fields: [...uploadCollection.fields, { name: 'deletedAt', type: 'date' } as CollectionField] }
		: uploadCollection;
	return schemaFields(injectOrderFields(injectDraftStatusField(
		{ ...withTrash, fields: injectSlugFields(withTrash) },
		'collection',
		config,
	), config).fields);
}

/**
 * Campos efectivos de esquema de un global (slugs con lock, `_status` de
 * drafts, poda de `join`/`ui`) — misma fuente única para `migrate:create`.
 *
 * Identidad de Payload: cada global vive en su propia tabla/colección, con un
 * `id` normal generado por el adapter y un campo `globalType` (el slug) que lo
 * identifica. El `id` del singleton ya NO es el slug.
 */
export function globalSchemaFields(global: Global, config: FlexiCmsConfig): FlattenedField[] {
	const globalWithSlugLocks = { ...global, fields: injectGlobalSlugFields(global) };
	const fields = schemaFields(injectDraftStatusField(globalWithSlugLocks, 'global', config).fields);
	if (fields.some((field) => field.name === 'globalType')) return fields;
	return [{ name: 'globalType', type: 'text', required: true } as FlattenedField, ...fields];
}

/** Datos iniciales de la fila única de un global (defaults + `globalType`). */
export function globalBootstrapData(
	global: Global,
	fields: readonly FlattenedField[],
	config: FlexiCmsConfig,
	saved: Record<string, unknown> = {},
	args: { user?: Record<string, unknown> | null; locale?: string; req?: unknown } = {},
): Record<string, unknown> {
	const globalWithSlugLocks = { ...global, fields: injectGlobalSlugFields(global) };
	const defaults = Object.fromEntries(
		fields
			.filter((field) => field.name !== 'globalType' && field.defaultValue === undefined)
			.map((field) => [field.name, emptyValue(field)]),
	);
	applyFieldDefaults(globalWithSlugLocks.fields, defaults, {
		user: args.user ?? null,
		locale: args.locale,
		req: args.req as DefaultValueArgs['req'],
	});
	if (fields.some((field) => field.name === '_status')) defaults._status = 'draft';
	const data: Record<string, unknown> = {
		...wrapLocalizedDefaults(globalWithSlugLocks, defaults, config),
		...saved,
		globalType: global.slug,
	};
	ensureRowIds(globalWithSlugLocks.fields, data, config);
	return data;
}

/** El warning anti-mix (R5.2) se emite una sola vez por proceso. */
let antiMixWarned = false;

/**
 * Memoiza el schema sync por objeto de config: las páginas del Admin llaman a
 * `ensureSchema()` en cada render y no debe repetirse la introspección de
 * tablas/columnas/índices en cada petición. Un reload de config en dev crea un
 * objeto nuevo (`fresh`), que vuelve a ejecutar el sync; un fallo no queda
 * cacheado y se reintenta en la siguiente llamada.
 */
const ensuredSchemaPromises = new WeakMap<FlexiCmsConfig, Promise<void>>();

export function ensureSchema(config: FlexiCmsConfig = getFlexicmsConfig()): Promise<void> {
	const cached = ensuredSchemaPromises.get(config);
	if (cached) return cached;
	const promise = runEnsureSchema(config);
	ensuredSchemaPromises.set(config, promise);
	promise.catch(() => {
		if (ensuredSchemaPromises.get(config) === promise) {
			ensuredSchemaPromises.delete(config);
		}
	});
	return promise;
}

async function runEnsureSchema(config: FlexiCmsConfig) {
	const errors = validateConfigFromConfig(config);
	if (errors.length > 0) {
		throw new Error(`Configuración de flexicms inválida:\n${errors.map((e) => `  - ${e}`).join('\n')}`);
	}

	const db = config.db;
	// adapter-interface R3.3: reporte informativo de capacidades opcionales,
	// una sola vez por instancia de adapter (log, no fallo).
	reportAdapterCapabilities(db);
	// migrations R5.2 (F4): el push cambió algo estructural → se registra el
	// marker (solo dev) y se avisa si la DB también usa migraciones.
	let structuralChanges = false;
	for (const collection of config.collections) {
		// jobs/spec R5 (F5): con `jobsCollectionOverrides` la colección interna
		// está registrada para inspección, pero su tabla la sigue creando/
		// sincronizando `ensureJobsTable` — se salta la creación genérica.
		if (collection.slug === JOBS_TABLE) continue;
		const fields = collectionSchemaFields(collection, config);
		if (!(await db.tableExists(collection.slug))) {
			await db.createTable(collection.slug, fields);
			structuralChanges = true;
		} else {
			structuralChanges = (await syncColumns(db, collection.slug, fields)) || structuralChanges;
		}
		await db.ensureIndexes(collection.slug, fields);
		if (collection.indexes?.length) {
			if (typeof db.ensureCompoundIndexes === 'function') {
				await db.ensureCompoundIndexes(collection.slug, collection.indexes);
			} else {
		console.warn(`[flexicms:db] El adaptador no soporta indices compuestos (ensureCompoundIndexes); se omite collection ${collection.slug}`);
			}
		}
		if (collection.versions !== undefined) {
			// adapter-interface R1.2: `versions` = ensureVersionStore + getVersionsTableName.
			if (!adapterCapabilities(db).versions) {
				throw new Error(`El adaptador de base de datos no soporta Versions (collection '${collection.slug}')`);
			}
			await db.ensureVersionStore!(versionsTableName(db, collection, 'collection'));
		}
		if (hasAuth(collection) && !usernamesBackfilled) {
			await backfillUsernames(db, collection);
		}
	}
	usernamesBackfilled = true;

	const sessionsUsed = config.collections.some((c) => hasAuth(c) && normalizeAuth(c.auth).useSessions);
	if (sessionsUsed) {
		await ensureSessionsTable(db);
	}

	// jobs-queue: tabla interna de jobs (invisible a REST/Admin), creada siempre
	// que exista config.jobs (o por defecto, para soportar encolado program�tico).
	const enableConcurrencyControl = Boolean(config.jobs?.enableConcurrencyControl);
	await ensureJobsTable(db, enableConcurrencyControl);
	// schedules/spec R2 (D5): global interno de stats del scheduler (fila
	// única, invisible a REST/Admin) — `lastScheduled` por queueable-key.
	await ensureJobsStatsTable(db);

	// admin/locked-documents/spec R2: tabla interna de locks (invisible a
	// REST/Admin), con índice único (slug, docId). Se crea siempre: el
	// locking está habilitado por defecto en colecciones y globals.
	await ensureLocksTable(db);

	for (const global of config.globals ?? []) {
		const fields = globalSchemaFields(global, config);
		const exists = await db.tableExists(global.slug);
		if (!exists) {
			await db.createTable(global.slug, fields);
			structuralChanges = true;
			await db.create(global.slug, globalBootstrapData(global, fields, config));
		} else {
			// Migración de globals heredados (`id = slug`, sin `globalType`):
			// conservamos los valores de campos, regeneramos el id y añadimos
			// el discriminador. Los adapters sin DDL (Mongo/memory) solo
			// necesitan reinsertar el documento: su id ya es un string normal.
			const legacy = (await db.list(global.slug, { limit: 2 }))
				.filter((row) => row.id === global.slug || row.globalType === undefined);
			for (const row of legacy) await db.delete(global.slug, row.id as string | number);
			// Idempotente: repara también estados parciales de migraciones
			// anteriores (columna `id` convertida a texto sin PRIMARY KEY).
			if (adapterCapabilities(db).globalIdentity) {
				structuralChanges = (await db.normalizeGlobalTable!(global.slug)) || structuralChanges;
			}
			if (legacy.length > 0) {
				for (const row of legacy) {
					const saved = Object.fromEntries(
						Object.entries(row).filter(([key, value]) =>
							!['id', 'createdAt', 'updatedAt', 'globalType'].includes(key)
							&& value !== null && value !== undefined),
					);
					await db.create(global.slug, globalBootstrapData(global, fields, config, saved));
				}
				structuralChanges = true;
			}
			structuralChanges = (await syncColumns(db, global.slug, fields)) || structuralChanges;
		}
		await db.ensureIndexes(global.slug, fields);
		if (global.indexes?.length) {
			if (typeof db.ensureCompoundIndexes === 'function') {
				await db.ensureCompoundIndexes(global.slug, global.indexes);
			} else {
		console.warn(`[flexicms:db] El adaptador no soporta indices compuestos (ensureCompoundIndexes); se omite global ${global.slug}`);
			}
		}
		if (global.versions !== undefined) {
			// adapter-interface R1.2: `versions` = ensureVersionStore + getVersionsTableName.
			if (!adapterCapabilities(db).versions) {
				throw new Error(`El adaptador de base de datos no soporta Versions (global '${global.slug}')`);
			}
			await db.ensureVersionStore!(versionsTableName(db, global, 'global'));
		}
	}

	// mongodb-adapter R2.2: nombres canónicos para el acceso directo
	// (`flexicms.db.collections`/`.globals`/`.versions`). Opcional: los adapters
	// sin acceso directo lo ignoran. Versions registra el nombre completo del
	// store porque el sufijo difiere por scope (`getVersionsTableName`).
	db.registerDirectAccessNames?.({
		collections: [
			// F5: con override, `flexicms_jobs` ya está en `config.collections`;
			// se deduplica para no registrar el nombre dos veces.
			...new Set([...config.collections.map((collection) => collection.slug), JOBS_TABLE, LOCKS_TABLE]),
		],
		globals: (config.globals ?? []).map((global) => global.slug),
		versions: [
			...config.collections
				.filter((collection) => collection.versions !== undefined)
				.map((collection) => ({ slug: collection.slug, name: versionsTableName(db, collection, 'collection') })),
			...(config.globals ?? [])
				.filter((global) => global.versions !== undefined)
				.map((global) => ({ slug: global.slug, name: versionsTableName(db, global, 'global') })),
		],
	});

	// migrations R5.2 (F4): registro del push — solo en dev, la DB de dev se
	// trata como sandbox (R5.1); en producción el esquema se gestiona con
	// migraciones. Best-effort: el marker no debe romper el boot.
	if (structuralChanges && process.env.NODE_ENV !== 'production') {
		try {
			await recordSchemaPushMarker(db);
			if (!antiMixWarned && (await migrationsApplied(db))) {
				antiMixWarned = true;
				console.warn(
					'[flexicms:db] Push de esquema con cambios sobre una DB que también tiene migraciones aplicadas: push y migrate no se usan de forma intercambiable (spec migrations R5.2). Gestiona el esquema de esta DB con un solo método (migraciones, o push desactivando las migraciones en dev).',
				);
			}
		} catch {
			// El marker es diagnóstico: un fallo aquí no degrada el sync.
		}
	}
}

/**
 * Poda/sync de columnas de una tabla existente. Devuelve si el push aplicó
 * cambios estructurales (drops confirmados, conversiones de tipo, columnas
 * nuevas con introspección real) — la señal del marker anti-mix (R5.2).
 */
async function syncColumns(db: DatabaseAdapter, table: string, fields: FlattenedField[]): Promise<boolean> {
	// adapter-interface R1.2: sin introspección de columnas no hay poda de esquema.
	if (!adapterCapabilities(db).listColumns || !adapterCapabilities(db).dropColumn) return false;
	const existing = await db.listColumns!(table);
	let changed = false;
	// Columnas nuevas: cuentan como cambio solo con introspección real de
	// tipos (`columnTypeOf`); sin ella (Mongo `listColumns` → []) no se pueden
	// distinguir de las ya persistidas en documentos.
	if (adapterCapabilities(db).columnTypeOf) {
		const existingNames = new Set(existing.map((entry) => entry.column));
		if (fields.some((f) => !existingNames.has(f.name))) changed = true;
	}
	const wanted = [
		'id',
		'createdAt',
		'updatedAt',
		// Legacy (pre-1.x): no dropear hasta que `migrateTimestamps` los renombre.
		'created_at',
		'updated_at',
		...fields.map((f) => f.name),
	];
	const candidates = dropColumnCandidates(table, existing.map((entry) => entry.column), wanted);
	if (candidates.length > 0) {
		// migrations R4.4 (push): clasificar contra la DB real y confirmar antes
		// de dropear — nunca en silencio. Sin confirmación se retienen las
		// columnas y la sync no destructiva continúa.
		const destructive = await classifySchemaChanges(db, candidates);
		const decision = await confirmDataLoss(destructive, {
			acceptDataLoss:
				process.env.FLEXICMS_ACCEPT_DATA_LOSS === '1' || process.env.FLEXICMS_ACCEPT_DATA_LOSS === 'true',
			prompt: isInteractiveTTY() ? ttyConfirm : undefined,
			action: 'push schema to database',
		});
		const retained = candidates.map((c) => c.column).join(', ');
		if (decision.accepted) {
			for (const candidate of candidates) {
				await db.dropColumn!(table, candidate.column);
			}
			changed = true;
		} else if (decision.reason === 'non-interactive') {
			console.error(
				`[flexicms:db] Poda omitida en "${table}": cambios destructivos sin confirmación (sin TTY y sin FLEXICMS_ACCEPT_DATA_LOSS). Columnas retenidas: ${retained}`,
			);
		} else {
			console.error(`[flexicms:db] Poda rechazada en "${table}". Columnas retenidas: ${retained}`);
		}
	}
	// migrations R4.5 (push, parity dev con Payload): cambios de tipo incompatibles
	// contra la DB real — caso nominal `localized` ↔ simple (R5.3, TEXT ↔ JSONB).
	// Se confirma antes de convertir (drop + recreate con el tipo nuevo); sin
	// confirmación la columna se retiene tal cual y la sync no destructiva sigue.
	if (await syncColumnTypeChanges(db, table, fields, existing)) changed = true;
	await db.ensureColumns(table, fields);
	return changed;
}

/**
 * Diff de cambios de tipo del push de esquema (R4.5). El adapter aporta la
 * fuente única de tipos (`columnTypeOf`); sin ella no hay detección.
 * Devuelve si aplicó conversiones (señal del marker anti-mix, R5.2).
 */
async function syncColumnTypeChanges(
	db: DatabaseAdapter,
	table: string,
	fields: readonly FlattenedField[],
	existing: readonly { column: string; type: string }[],
): Promise<boolean> {
	if (!adapterCapabilities(db).columnTypeOf) return false;
	const changes = typeChangeCandidates(
		table,
		existing,
		fields.map((f) => ({
			name: f.name,
			columnType: db.columnTypeOf!(f),
			localized: (f as FlattenedField & { localized?: boolean }).localized === true,
		})),
	);
	if (changes.length === 0) return false;
	const destructive = await classifySchemaChanges(db, changes);
	const decision = await confirmDataLoss(destructive, {
		acceptDataLoss:
			process.env.FLEXICMS_ACCEPT_DATA_LOSS === '1' || process.env.FLEXICMS_ACCEPT_DATA_LOSS === 'true',
		prompt: isInteractiveTTY() ? ttyConfirm : undefined,
		action: 'push schema to database',
	});
	if (decision.accepted) {
		for (const change of changes) {
			await db.dropColumn!(table, change.column);
		}
		console.info(
			`[flexicms:db] Cambios de tipo aplicados en "${table}": ${changes
				.map((c) => `"${c.column}" (${c.from} → ${c.to}${c.reason ? ` — ${c.reason}` : ''})`)
				.join(', ')}`,
		);
		// `ensureColumns` (al final de syncColumns) recrea las columnas con el
		// tipo pedido por la config.
		return true;
	}
	const detail = destructive
		.map((d) => (d.change.kind === 'typeChange' ? `"${d.change.column}" (${d.change.from} → ${d.change.to}; ${d.rows} filas)` : ''))
		.filter(Boolean)
		.join(', ');
	if (decision.reason === 'non-interactive') {
		console.error(
			`[flexicms:db] Cambios de tipo retenidos en "${table}": sin confirmación (sin TTY y sin FLEXICMS_ACCEPT_DATA_LOSS). El esquema pedido por la config NO está aplicado: ${detail}. Corre "flexicms migrate:create" + "flexicms migrate", o acepta el prompt en una TTY.`,
		);
	} else {
		console.error(
			`[flexicms:db] Cambios de tipo rechazados en "${table}". El esquema pedido por la config NO está aplicado: ${detail}. Corre "flexicms migrate:create" + "flexicms migrate" para aplicarlos.`,
		);
	}
	return false;
}
