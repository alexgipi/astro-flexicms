import type { CollectionField } from '../../../src/lib/flexi/types';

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
export type GeoPoint = [number, number];

export type GeoJsonPoint = { type: 'Point'; coordinates: GeoPoint };
export type GeoJsonLineString = { type: 'LineString'; coordinates: GeoPoint[] };
export type GeoJsonPolygon = { type: 'Polygon'; coordinates: GeoPoint[][] };
export type GeoJsonGeometry = GeoJsonPoint | GeoJsonLineString | GeoJsonPolygon;

/** Centro de `near`: `[lng, lat]`, `{lon,lat}`/`{lng,lat}` o GeoJSON `Point`. */
export type GeoCenter = GeoPoint | { lon: number; lat: number } | { lng: number; lat: number } | GeoJsonPoint;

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

export interface GeoBounds {
	minLng: number;
	maxLng: number;
	minLat: number;
	maxLat: number;
}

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

export interface DatabaseAdapter {
	tableExists(name: string): Promise<boolean>;
	createTable(name: string, fields: CollectionField[]): Promise<void>;
	dropTable?(name: string): Promise<void>;
	ensureColumns(name: string, fields: CollectionField[]): Promise<void>;
	ensureIndexes(name: string, fields: CollectionField[]): Promise<void>;
	listColumns?(name: string): Promise<string[]>;
	dropColumn?(name: string, column: string): Promise<void>;
	/** Migración 1.x: renombra los timestamps legacy (`created_at`/`updated_at`) a camelCase (`createdAt`/`updatedAt`) y garantiza que existan. Idempotente. */
	migrateTimestamps?(name: string): Promise<void>;
	list(name: string, options?: ListOptions): Promise<Record<string, unknown>[]>;
	/** Valores distintos de una columna (local-api L18 `findDistinct`). Opcional: la operación falla si el adaptador no lo expone. */
	distinct?(name: string, field: string, options?: DistinctOptions): Promise<DistinctResult>;
	get(name: string, id: string | number, options?: { select?: string[] }): Promise<Record<string, unknown> | null>;
	count(name: string, where?: Where): Promise<number>;
	create(name: string, data: Record<string, unknown>): Promise<Record<string, unknown>>;
	update(name: string, id: string | number, data: Record<string, unknown>): Promise<Record<string, unknown> | null>;
	delete(name: string, id: string | number): Promise<Record<string, unknown> | null>;
	transaction?<T>(fn: (adapter: DatabaseAdapter) => Promise<T>): Promise<T>;
	/** Ensure a dedicated versions envelope store exists. Optional on adapters without Versions support. */
	ensureVersionStore?(name: string): Promise<void>;
	/** Resolve a collection/global versions store name, including adapter-specific suffixes. */
	getVersionsTableName?(slug: string, scope: 'collection' | 'global'): string;
	/** El adaptador resuelve los operadores geo de forma nativa (mongo → `2dsphere`/GeoJSON). */
	nativeGeo?: boolean;
	/** Candidatos (id + punto) dentro de un bbox — prefilter SQL para la reescritura geo (postgres). */
	geoCandidates?(name: string, field: string, bounds: GeoBounds): Promise<GeoCandidate[]>;
}
