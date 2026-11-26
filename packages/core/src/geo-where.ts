import { getCollection } from './collections';
import { flattenFieldPaths, getAtPath } from './layout';
import {
	centerBounds,
	geometryBounds,
	geometryContains,
	greatCircleDeg,
	toGeoPoint,
	validateGeometry,
} from './geo';
import type { FlexiCmsConfig } from './flexi/types';
import type {
	DatabaseAdapter,
	GeoBounds,
	GeoJsonGeometry,
	GeoCandidate,
	NearOperand,
	Where,
} from '@flexicms/db';
import { adapterCapabilities } from '@flexicms/db/capabilities';

/**
 * Operadores geo de `point` (spec `specs/queries/geo-operators/`).
 *
 * - **Mongo** (`db.nativeGeo`): se validan los operandos y se dejan intactos
 *   para que el adaptador los traduzca a `$nearSphere`/`$geoWithin`/
 *   `$geoIntersects` (storage GeoJSON + `2dsphere`).
 * - **Postgres**: `near`/`within`/`intersects` se resuelven en la capa API
 *   (patrón de `resolveNestedWhere`): prefilter bbox → test exacto JS →
 *   reescritura a `{ campo: { in: [ids] } }`; `near` devuelve los ids ordenados
 *   por distancia para el `ORDER BY array_position` del adaptador (R4/R7).
 */

export const GEO_OPERATORS = new Set(['near', 'within', 'intersects']);

export interface GeoNear {
	field: string;
	ids?: (string | number)[];
}

export type GeoResolution = { where: Where; near?: GeoNear } | { error: string };

/** Error con mensaje de validación limpio (se traduce a 400). */
class GeoResolutionError extends Error {}

/**
 * Validación pura de un operando geo (R2). `field` es el campo objetivo
 * (`{ type }`); devuelve el mensaje de error o `undefined` si es válido.
 */
export function validateGeoOperand(field: { type?: string } | undefined, operator: string, operand: unknown): string | undefined {
	if (field?.type !== 'point') {
		return `El operador '${operator}' solo aplica a campos point`;
	}
	if (operator === 'near') {
		const near = operand as Partial<NearOperand> | undefined;
		const center = toGeoPoint(near?.point);
		if (!center) {
			return "near: el centro 'point' debe ser [lng, lat], {lon,lat}, {lng,lat} o un GeoJSON Point válido";
		}
		const [lng, lat] = center;
		if (lat < -90 || lat > 90 || lng < -180 || lng > 180) {
			return `near: coordenadas fuera de rango (lat ∈ [-90,90], lng ∈ [-180,180]) — recibido [${lng}, ${lat}]`;
		}
		if (near?.maxDistance !== undefined && near.maxDistance !== null) {
			if (typeof near.maxDistance !== 'number' || !Number.isFinite(near.maxDistance) || near.maxDistance < 0) {
				return 'near: maxDistance debe ser un número >= 0';
			}
		}
		return undefined;
	}
	if (operator === 'within' || operator === 'intersects') {
		return validateGeometry(operand);
	}
	return `Operador geo desconocido: ${operator}`;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value) && !(value instanceof Date);
}

function hasGeo(value: unknown): boolean {
	return isPlainObject(value) && Object.keys(value).some((k) => GEO_OPERATORS.has(k));
}

/** Candidatos (id + punto) dentro de un bbox: `geoCandidates` SQL o scan genérico. */
async function fetchCandidates(db: DatabaseAdapter, slug: string, field: string, bounds: GeoBounds): Promise<GeoCandidate[]> {
	// adapter-interface R1.2: capacidad resuelta una sola vez; `!` garantizado por el gate.
	if (adapterCapabilities(db).geoCandidates && !field.includes('.')) return db.geoCandidates!(slug, field, bounds);
	// Anidado (o sin geoCandidates): scan JS de los puntos del path (geo-nested/spec R5).
	const root = field.split('.')[0];
	const rows = await db.list(slug, { where: { [root]: { exists: true } } as Where, select: ['id', root], limit: 0 });
	const out: GeoCandidate[] = [];
	for (const row of rows) {
		for (const value of getAtPath(row, field)) {
			const point = toGeoPoint(value);
			if (!point) continue;
			if (point[0] < bounds.minLng || point[0] > bounds.maxLng || point[1] < bounds.minLat || point[1] > bounds.maxLat) continue;
			// Un doc con varias ocurrencias (array/blocks) aporta un candidato por punto.
			out.push({ id: row.id as string | number, point });
		}
	}
	return out;
}

const intersectIds = (ids: Set<string | number> | null, matched: (string | number)[]): Set<string | number> => {
	const set = new Set(matched);
	if (!ids) return set;
	return new Set([...ids].filter((id) => set.has(id)));
};

interface FieldGeo {
	nonGeo: Record<string, unknown>;
	matched: (string | number)[];
	nearOrderIds?: (string | number)[];
}

async function resolveFieldGeo(
	db: DatabaseAdapter,
	slug: string,
	field: string,
	filter: Record<string, unknown>,
): Promise<FieldGeo> {
	const nonGeo: Record<string, unknown> = {};
	const geoOps: [string, unknown][] = [];
	for (const [op, operand] of Object.entries(filter)) {
		if (GEO_OPERATORS.has(op)) geoOps.push([op, operand]);
		else nonGeo[op] = operand;
	}

	let ids: Set<string | number> | null = null;
	let nearOrder: (string | number)[] = [];

	for (const [op, operand] of geoOps) {
		let matched: (string | number)[];
		if (op === 'near') {
			const near = operand as NearOperand;
			const center = toGeoPoint(near.point);
			if (!center) continue;
			const bounds = centerBounds(center, near.maxDistance);
			const candidates = await fetchCandidates(db, slug, field, bounds);
			const ranked = candidates
				.map((c) => ({ id: c.id, d: greatCircleDeg(center, c.point) }))
				.filter((c) => near.maxDistance === undefined || c.d <= near.maxDistance)
				.sort((a, b) => a.d - b.d);
			// Un doc (array/blocks) puede aportar varios puntos: su entrada es la mínima.
			const bestByDoc = new Map<string | number, number>();
			for (const c of ranked) {
				if (!bestByDoc.has(c.id)) bestByDoc.set(c.id, c.d);
			}
			nearOrder = [...bestByDoc.entries()]
				.sort((a, b) => a[1] - b[1])
				.map(([id]) => id);
			matched = nearOrder;
		} else {
			const geometry = operand as GeoJsonGeometry;
			const bounds = geometryBounds(geometry);
			const candidates = await fetchCandidates(db, slug, field, bounds);
			matched = candidates.filter((c) => geometryContains(geometry, c.point)).map((c) => c.id);
		}
		ids = intersectIds(ids, matched);
	}

	return {
		nonGeo,
		matched: ids ? [...ids] : [],
		nearOrderIds:
			nearOrder.length > 0 && ids && ids.size > 0 ? nearOrder.filter((id) => ids!.has(id)) : undefined,
	};
}

/**
 * Resuelve los operadores geo del `where` (validación de operandos + reescritura
 * postgres / passthrough mongo). Devuelve `{ where, near }` listo para
 * `list`/`count` con `ListOptions.near` para el orden por distancia (R9).
 */
export async function resolveGeoWhere(
	col: string,
	where: Where | undefined,
	config: FlexiCmsConfig,
	db: DatabaseAdapter = config.db,
): Promise<GeoResolution> {
	const collection = getCollection(col, config);
	if (!collection) return { error: `Unknown collection: ${col}` };
	// adapter-interface R1.3: flag declarada, consultada al resolvedor único.
	const native = adapterCapabilities(db).nativeGeo;
	const pointFields = new Map(
		flattenFieldPaths(collection.fields)
			.filter((f) => f.field.type === 'point')
			.map((f) => [f.path, f.field]),
	);

	const near: GeoNear = { field: '' };
	let hasNear = false;

	const walk = async (node: Where): Promise<Where> => {
		const next: Record<string, unknown> = {};
		for (const [key, value] of Object.entries(node)) {
			if (key === 'and' || key === 'or') {
				next[key] = await Promise.all((value as Where[]).map((sub) => walk(sub)));
				continue;
			}
			if (!hasGeo(value)) {
				next[key] = value;
				continue;
			}

			const field = pointFields.get(key);
			for (const op of Object.keys(value as Record<string, unknown>)) {
				if (!GEO_OPERATORS.has(op)) continue;
				const err = validateGeoOperand(field, op, (value as Record<string, unknown>)[op]);
				if (err) throw new GeoResolutionError(err);
			}

			if (native) {
				next[key] = value;
				if (!hasNear && Object.keys(value as Record<string, unknown>).includes('near')) {
					hasNear = true;
					near.field = key;
				}
				continue;
			}

			if (key.includes('.')) {
				// geo-nested/spec R5: candidatos JS sobre el contenedor raíz.
				const resolved = await resolveFieldGeo(db, collection.slug, key, value as Record<string, unknown>);
				if (Object.keys(resolved.nonGeo).length > 0) next[key] = resolved.nonGeo;
				next.id = { in: resolved.matched };
				if (resolved.nearOrderIds && !hasNear) {
					hasNear = true;
					near.field = key;
					near.ids = resolved.nearOrderIds;
				}
				continue;
			}
			const resolved = await resolveFieldGeo(db, collection.slug, key, value as Record<string, unknown>);
			if (Object.keys(resolved.nonGeo).length > 0) next[key] = resolved.nonGeo;
			next.id = { in: resolved.matched };
			if (resolved.nearOrderIds && !hasNear) {
				hasNear = true;
				near.field = key;
				near.ids = resolved.nearOrderIds;
			}
		}
		return next as Where;
	};

	try {
		const resolvedWhere = await walk(where ?? {});
		return hasNear ? { where: resolvedWhere, near } : { where: resolvedWhere };
	} catch (error) {
		return { error: error instanceof GeoResolutionError ? error.message : String((error as Error).message ?? error) };
	}
}