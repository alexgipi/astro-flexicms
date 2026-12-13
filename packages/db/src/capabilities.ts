import type { DatabaseAdapter, OptionalAdapterMethod, RequiredAdapterMethod } from './types';

/**
 * Resolvedor único de capacidades del contrato `DatabaseAdapter`
 * (spec `specs/database/adapter-interface/` F2): el core consulta aquí, nunca
 * con `typeof` dispersos (R1.3).
 */

/** Métodos obligatorios del contrato (R1.1); se validan en `defineConfig()`. */
export const REQUIRED_ADAPTER_METHODS = [
	'tableExists',
	'createTable',
	'ensureColumns',
	'ensureIndexes',
	'list',
	'get',
	'count',
	'create',
	'update',
	'delete',
] as const satisfies readonly RequiredAdapterMethod[];

/** Capacidades opcionales resueltas de un adapter (R1.2/R1.3). */
export interface AdapterCapabilities {
	/** `transaction` all-or-nothing; sin ella no hay rollback automático entre pasos. */
	transactions: boolean;
	/**
	 * Acceso directo por ID (transactions R3): `beginTransaction`/
	 * `commitTransaction`/`rollbackTransaction` + `transactionAdapter`
	 * (implícito con `transactions` en los adapters propios). Sin él, las ops
	 * usan el callback `transaction` y `req.transactionID` no se comparte.
	 */
	transactionIDs: boolean;
	/** `distinct` nativo (local-api L18); la operación falla con error explícito sin él. */
	distinct: boolean;
	/** `dropTable`; las operaciones destructivas lo exigen con error explícito. */
	dropTable: boolean;
	/** `listColumns`: introspección de columnas con tipos (poda en `ensureSchema`, diff de migraciones). */
	listColumns: boolean;
	/** `columnTypeOf`: tipo de columna que el adapter crearía para un campo (diff de cambios de tipo del push, `localized` ↔ simple). */
	columnTypeOf: boolean;
	/** `dropColumn`: poda de columnas huérfanas en `ensureSchema`. */
	dropColumn: boolean;
	/** `migrateTimestamps`: renombrado legacy de timestamps. */
	migrateTimestamps: boolean;
	/** `ensureVersionStore` + `getVersionsTableName`: envelopes de versions (R2.4). */
	versions: boolean;
	/** `nativeGeo` (R1.3): geo nativo del adapter frente a la reescritura del core. */
	nativeGeo: boolean;
	/** `geoCandidates`: prefilter bbox para la reescritura geo del core. */
	geoCandidates: boolean;
	/** `dropDatabase` (mongodb-adapter R3.8): sujeto de tests; no se reporta como degradación. */
	dropDatabase: boolean;
	/** ensureCompoundIndexes (indexes R4): indices compuestos por coleccion/global. */
	compoundIndexes: boolean;
	/** `normalizeGlobalTable`: normalización de globals legacy a id + `globalType`. */
	globalIdentity: boolean;
}

const isMethod = (adapter: object, key: string): boolean =>
	typeof (adapter as Record<string, unknown>)[key] === 'function';

/**
 * Métodos obligatorios ausentes (R1.1). `defineConfig()` lo usa para fallar
 * con error explícito al registrar un adapter no conforme.
 */
export function missingAdapterMethods(adapter: unknown): string[] {
	if (typeof adapter !== 'object' || adapter === null) return [...REQUIRED_ADAPTER_METHODS];
	return REQUIRED_ADAPTER_METHODS.filter((method) => !isMethod(adapter, method));
}

/** Resuelve las capacidades de `adapter` (una pasada, sin caché). */
export function resolveAdapterCapabilities(adapter: DatabaseAdapter): AdapterCapabilities {
	return {
		transactions: isMethod(adapter, 'transaction'),
		transactionIDs:
			isMethod(adapter, 'beginTransaction') &&
			isMethod(adapter, 'commitTransaction') &&
			isMethod(adapter, 'rollbackTransaction') &&
			isMethod(adapter, 'transactionAdapter'),
		distinct: isMethod(adapter, 'distinct'),
		dropTable: isMethod(adapter, 'dropTable'),
		listColumns: isMethod(adapter, 'listColumns'),
		columnTypeOf: isMethod(adapter, 'columnTypeOf'),
		dropColumn: isMethod(adapter, 'dropColumn'),
		migrateTimestamps: isMethod(adapter, 'migrateTimestamps'),
		versions: isMethod(adapter, 'ensureVersionStore') && isMethod(adapter, 'getVersionsTableName'),
		nativeGeo: adapter.nativeGeo === true,
		geoCandidates: isMethod(adapter, 'geoCandidates'),
		dropDatabase: isMethod(adapter, 'dropDatabase'),
		compoundIndexes: isMethod(adapter, 'ensureCompoundIndexes'),
		globalIdentity: isMethod(adapter, 'normalizeGlobalTable'),
	};
}

const capabilitiesCache = new WeakMap<DatabaseAdapter, AdapterCapabilities>();

/**
 * Capacidades de `adapter` resueltas **una sola vez por instancia** (F2) y
 * consultadas por el core en lugar de chequeos dispersos.
 */
export function adapterCapabilities(adapter: DatabaseAdapter): AdapterCapabilities {
	let capabilities = capabilitiesCache.get(adapter);
	if (capabilities === undefined) {
		capabilities = resolveAdapterCapabilities(adapter);
		capabilitiesCache.set(adapter, capabilities);
	}
	return capabilities;
}

/**
 * Capacidades que el reporte de inicialización menciona (R1.2). `nativeGeo`
 * queda fuera: es una estrategia válida de R1.3, no una degradación.
 */
const REPORTABLE_CAPABILITIES: readonly (keyof AdapterCapabilities)[] = [
	'transactions',
	'distinct',
	'dropTable',
	'listColumns',
	'columnTypeOf',
	'dropColumn',
	'migrateTimestamps',
	'versions',
	'geoCandidates',
];

const reportedAdapters = new WeakSet<DatabaseAdapter>();

const adapterName = (adapter: DatabaseAdapter): string => {
	const name = (adapter as { constructor?: { name?: unknown } }).constructor?.name;
	return typeof name === 'string' && name !== '' && name !== 'Object' ? name : 'adapter';
};

/**
 * R3.3 — reporte informativo (no fallo) al inicializar: qué capacidades
 * opcionales faltan. Se emite una sola vez por instancia de adapter; el log
 * es inyectable para tests.
 */
export function reportAdapterCapabilities(
	adapter: DatabaseAdapter,
	log: (message: string) => void = console.info,
): void {
	if (reportedAdapters.has(adapter)) return;
	reportedAdapters.add(adapter);
	const capabilities = adapterCapabilities(adapter);
	const missing = REPORTABLE_CAPABILITIES.filter((key) => !capabilities[key]);
	log(
		missing.length === 0
			? `[flexicms:db] ${adapterName(adapter)}: contrato conforme; todas las capacidades opcionales disponibles`
			: `[flexicms:db] ${adapterName(adapter)}: contrato conforme; capacidades opcionales no disponibles: ${missing.join(', ')}`,
	);
}
