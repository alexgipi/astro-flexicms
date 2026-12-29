export type { CollectionIndex } from '@flexicms/core/flexi/types';
export type {
	DatabaseAdapter,
	ExistingColumn,
	FieldFilter,
	FieldValue,
	GeoBounds,
	GeoCandidate,
	GeoCenter,
	GeoJsonGeometry,
	GeoJsonLineString,
	GeoJsonPoint,
	GeoJsonPolygon,
	GeoPoint,
	IDType,
	ListOptions,
	NearOperand,
	NearSort,
	OptionalAdapterMember,
	OptionalAdapterMethod,
	Operator,
	PopulateType,
	RequiredAdapterMethod,
	SelectType,
	SortKey,
	Where,
} from './types';
export {
	REQUIRED_ADAPTER_METHODS,
	adapterCapabilities,
	missingAdapterMethods,
	reportAdapterCapabilities,
	resolveAdapterCapabilities,
} from './capabilities';
export type { AdapterCapabilities } from './capabilities';

export { postgresAdapter } from './postgres';
export type { PostgresAdapterOptions } from './postgres';
export { mongoAdapter } from './mongo';
export type { MongoAdapterOptions } from './mongo';
// Nota: NO re-exportar valores de './migrate' desde el barrel. migrate.ts usa
// `import()` dinámico con URLs resueltas en runtime para cargar migraciones, y
// al entrar al grafo SSR de Vite (vía este barrel) dispara un warning de
// análisis en el dev server, aunque la app nunca ejecuta migraciones. El CLI
// importa por el subpath '@flexicms/db/migrate', que no pasa por Vite. Los
// re-exports de tipo sí se mantienen: `export type` se borra en compilación y
// no arrastra el módulo al grafo.
export type { Migration, MigrationOptions, MigrateUpArgs, MigrateDownArgs, AppliedMigration, DataLossControl } from './migrate';
export {
	classifySchemaChanges,
	confirmDataLoss,
	dropColumnCandidates,
	formatDataLossWarning,
	isInteractiveTTY,
	ttyConfirm,
} from './schema-diff';
export type {
	SchemaChange,
	DestructiveChange,
	DataLossConfirmOptions,
	DataLossDecision,
} from './schema-diff';