import { describe, expect, it } from 'vitest';
import type { CollectionField, CollectionIndex } from '@flexicms/core/flexi/types';
import { REQUIRED_ADAPTER_METHODS } from '../src/capabilities';
import type {
	DatabaseAdapter,
	DistinctOptions,
	DistinctResult,
	ExistingColumn,
	GeoBounds,
	GeoCandidate,
	ListOptions,
	OptionalAdapterMember,
	OptionalAdapterMethod,
	RequiredAdapterMethod,
	Where,
} from '../src/types';

/**
 * Fase 1 — contrato formal (adapter-interface R1/R2). Aserciones de tipo: se
 * verifican con `tsc --noEmit` (`pnpm typecheck` / `pnpm --filter @flexicms/db
 * typecheck`); el runtime de vitest solo ejecuta la lista de obligatorios.
 */

/** Igualdad exacta de tipos (falla la compilación si divergen). */
type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2) ? true : false;

/** Claves obligatorias de una interface (métodos y flags). */
type RequiredKeys<T> = { [K in keyof T]-?: {} extends Pick<T, K> ? never : K }[keyof T];
/** Claves opcionales de una interface. */
type OptionalKeys<T> = { [K in keyof T]-?: {} extends Pick<T, K> ? K : never }[keyof T];

// ————— R1: declaración explícita obligatorios/opcionales en el tipo —————

const _requiredKeys: Equal<RequiredKeys<DatabaseAdapter>, RequiredAdapterMethod> = true;
const _optionalKeys: Equal<OptionalKeys<DatabaseAdapter>, OptionalAdapterMember> = true;

// ————— R1.1: firmas obligatorias —————

const _tableExists: Equal<DatabaseAdapter['tableExists'], (name: string) => Promise<boolean>> = true;
const _createTable: Equal<DatabaseAdapter['createTable'], (name: string, fields: CollectionField[]) => Promise<void>> = true;
const _ensureColumns: Equal<DatabaseAdapter['ensureColumns'], (name: string, fields: CollectionField[]) => Promise<void>> = true;
const _ensureIndexes: Equal<DatabaseAdapter['ensureIndexes'], (name: string, fields: CollectionField[]) => Promise<void>> = true;
const _list: Equal<DatabaseAdapter['list'], (name: string, options?: ListOptions) => Promise<Record<string, unknown>[]>> = true;
const _get: Equal<DatabaseAdapter['get'], (name: string, id: string | number, options?: { select?: string[] }) => Promise<Record<string, unknown> | null>> = true;
const _count: Equal<DatabaseAdapter['count'], (name: string, where?: Where) => Promise<number>> = true;
const _create: Equal<DatabaseAdapter['create'], (name: string, data: Record<string, unknown>) => Promise<Record<string, unknown>>> = true;
const _update: Equal<DatabaseAdapter['update'], (name: string, id: string | number, data: Record<string, unknown>) => Promise<Record<string, unknown> | null>> = true;
const _delete: Equal<DatabaseAdapter['delete'], (name: string, id: string | number) => Promise<Record<string, unknown> | null>> = true;

// ————— R1.2: firmas opcionales —————

const _dropTable: Equal<NonNullable<DatabaseAdapter['dropTable']>, (name: string) => Promise<void>> = true;
const _listColumns: Equal<NonNullable<DatabaseAdapter['listColumns']>, (name: string) => Promise<ExistingColumn[]>> = true;
const _columnTypeOf: Equal<NonNullable<DatabaseAdapter['columnTypeOf']>, (field: CollectionField) => string> = true;
const _dropColumn: Equal<NonNullable<DatabaseAdapter['dropColumn']>, (name: string, column: string) => Promise<void>> = true;
const _migrateTimestamps: Equal<NonNullable<DatabaseAdapter['migrateTimestamps']>, (name: string) => Promise<void>> = true;
const _distinct: Equal<NonNullable<DatabaseAdapter['distinct']>, (name: string, field: string, options?: DistinctOptions) => Promise<DistinctResult>> = true;
const _transaction: Equal<NonNullable<DatabaseAdapter['transaction']>, <T>(fn: (adapter: DatabaseAdapter) => Promise<T>) => Promise<T>> = true;
// transactions R3: acceso directo por ID sobre el registro del adapter.
const _beginTransaction: Equal<NonNullable<DatabaseAdapter['beginTransaction']>, () => Promise<string | null>> = true;
const _commitTransaction: Equal<NonNullable<DatabaseAdapter['commitTransaction']>, (id: string) => Promise<void>> = true;
const _rollbackTransaction: Equal<NonNullable<DatabaseAdapter['rollbackTransaction']>, (id: string) => Promise<void>> = true;
const _transactionAdapter: Equal<NonNullable<DatabaseAdapter['transactionAdapter']>, (id: string) => DatabaseAdapter> = true;
const _ensureVersionStore: Equal<NonNullable<DatabaseAdapter['ensureVersionStore']>, (name: string) => Promise<void>> = true;
const _getVersionsTableName: Equal<NonNullable<DatabaseAdapter['getVersionsTableName']>, (slug: string, scope: 'collection' | 'global') => string> = true;
const _geoCandidates: Equal<NonNullable<DatabaseAdapter['geoCandidates']>, (name: string, field: string, bounds: GeoBounds) => Promise<GeoCandidate[]>> = true;
// mongodb-adapter R2: acceso directo a handles nativos del motor.
const _registerDirectAccessNames: Equal<
	NonNullable<DatabaseAdapter['registerDirectAccessNames']>,
	(names: { collections?: string[]; globals?: string[]; versions?: Array<{ slug: string; name: string }> }) => void
> = true;
// mongodb-adapter R3.8: dropDatabase (sujeto de tests).
const _dropDatabase: Equal<NonNullable<DatabaseAdapter['dropDatabase']>, () => Promise<void>> = true;
// indexes R4: índices compuestos por colección/global.
const _ensureCompoundIndexes: Equal<NonNullable<DatabaseAdapter['ensureCompoundIndexes']>, (name: string, indexes: CollectionIndex[]) => Promise<void>> = true;
// globals: migración de la tabla del global a id + `globalType`.
const _normalizeGlobalTable: Equal<NonNullable<DatabaseAdapter['normalizeGlobalTable']>, (name: string) => Promise<boolean>> = true;

// ————— R1.3: flags/atributos de capacidad declarados —————

const _nativeGeo: Equal<DatabaseAdapter['nativeGeo'], boolean | undefined> = true;
// migrations R1.3: atributo de configuración del adapter (patrón R1.3).
const _migrationDir: Equal<DatabaseAdapter['migrationDir'], string | undefined> = true;
// postgres-adapter R10 / mongodb-adapter R3.6: atributo de configuración (patrón R1.3).
const _allowIDOnCreate: Equal<DatabaseAdapter['allowIDOnCreate'], boolean | undefined> = true;
// mongodb-adapter R3.2: atributo de configuración consultado por los bulk de la Local API.
const _bulkOperationsSingleTransaction: Equal<DatabaseAdapter['bulkOperationsSingleTransaction'], boolean | undefined> = true;
// mongodb-adapter R2.1: handles nativos por slug (estrechados por el adapter concreto).
const _collections: Equal<DatabaseAdapter['collections'], Record<string, object> | undefined> = true;
const _globals: Equal<DatabaseAdapter['globals'], Record<string, object> | undefined> = true;
const _versions: Equal<DatabaseAdapter['versions'], Record<string, object> | undefined> = true;

// ————— Asignabilidad: conforme = exactamente los 10 obligatorios —————

/** Adapter conforme mínimo: solo los métodos obligatorios de R1.1. */
const minimalAdapter: DatabaseAdapter = {
	async tableExists() {
		return false;
	},
	async createTable() {},
	async ensureColumns() {},
	async ensureIndexes() {},
	async list() {
		return [];
	},
	async get() {
		return null;
	},
	async count() {
		return 0;
	},
	async create() {
		return {};
	},
	async update() {
		return null;
	},
	async delete() {
		return null;
	},
};

// @ts-expect-error — R1.1: sin el obligatorio 'delete' el adapter no es conforme
const noDelete: DatabaseAdapter = {
	async tableExists() {
		return false;
	},
	async createTable() {},
	async ensureColumns() {},
	async ensureIndexes() {},
	async list() {
		return [];
	},
	async get() {
		return null;
	},
	async count() {
		return 0;
	},
	async create() {
		return {};
	},
	async update() {
		return null;
	},
};

// @ts-expect-error — R1.2: 'dropTable' es opcional ⇒ `undefined` posible sin guard
const _unguardedOptional: NonNullable<DatabaseAdapter['dropTable']> = minimalAdapter.dropTable;

// ————— Runtime: la lista de obligatorios es la de R1.1 —————

describe('adapter-interface R1.1 — métodos obligatorios', () => {
	it('REQUIRED_ADAPTER_METHODS enumera exactamente los 10 obligatorios', () => {
		expect([...REQUIRED_ADAPTER_METHODS]).toEqual([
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
		]);
	});
});
