export type GeoPoint = [number, number];
export type GeoJsonPoint = { type: 'Point'; coordinates: GeoPoint };
export type GeoJsonLineString = { type: 'LineString'; coordinates: GeoPoint[] };
export type GeoJsonPolygon = { type: 'Polygon'; coordinates: GeoPoint[][] };
export type GeoJsonGeometry = GeoJsonPoint | GeoJsonLineString | GeoJsonPolygon;
export type GeoCenter = GeoPoint | { lon: number; lat: number } | { lng: number; lat: number } | GeoJsonPoint;
export interface GeoBounds { minLng: number; maxLng: number; minLat: number; maxLat: number; }


/**
 * Algoritmos geo puros para los operadores `near`/`within`/`intersects`
 * (spec `specs/queries/geo-operators/`). Orden constante: `[lng, lat]` — índice
 * 0 = longitud (punto/spec R4 y geo-operators/plan Riesgos).
 *
 * - Cambia el plano del punto: haversine angular (grados) para distancias y
 *   ray casting / punto-sobre-segmento para `within`/`intersects` en postgres.
 * - Mongo resuelve nativo (`$nearSphere`/`$geoWithin`/`$geoIntersects`).
 */

const DEG = Math.PI / 180;

export function isValidCoord(lng: number, lat: number): boolean {
	return Number.isFinite(lng) && Number.isFinite(lat) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
}

export function isGeoJsonPoint(value: unknown): value is { type: 'Point'; coordinates: GeoPoint } {
	return (
		typeof value === 'object' &&
		value !== null &&
		(value as { type?: unknown }).type === 'Point' &&
		Array.isArray((value as { coordinates?: unknown }).coordinates)
	);
}

/** Normaliza un centro a `[lng, lat]`: `[lng, lat]`, `{lon,lat}`, `{lng,lat}` o GeoJSON `Point`. */
export function toGeoPoint(value: unknown): GeoPoint | null {
	if (Array.isArray(value) && value.length === 2 && typeof value[0] === 'number' && typeof value[1] === 'number') {
		return [value[0], value[1]];
	}
	if (isGeoJsonPoint(value)) {
		const [lng, lat] = value.coordinates;
		if (isValidCoord(lng, lat)) return [lng, lat];
		return null;
	}
	if (typeof value === 'object' && value !== null) {
		const obj = value as Record<string, unknown>;
		if (typeof obj.lon === 'number' && typeof obj.lat === 'number') return [obj.lon, obj.lat];
		if (typeof obj.lng === 'number' && typeof obj.lat === 'number') return [obj.lng, obj.lat];
	}
	return null;
}

export function toGeoJsonPoint(lng: number, lat: number): { type: 'Point'; coordinates: GeoPoint } {
	return { type: 'Point', coordinates: [lng, lat] };
}

const clamp = (v: number, min: number, max: number): number => Math.min(max, Math.max(min, v));

/** Distancia great-circle angular entre dos puntos, en grados (esfera, R≈6371 km). */
export function greatCircleDeg(a: GeoPoint, b: GeoPoint): number {
	const [lng1, lat1] = a;
	const [lng2, lat2] = b;
	const dLat = (lat2 - lat1) * DEG;
	const dLng = (lng2 - lng1) * DEG;
	const s = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * DEG) * Math.cos(lat2 * DEG) * Math.sin(dLng / 2) ** 2;
	return (2 * Math.asin(Math.min(1, Math.sqrt(s)))) / DEG;
}

/** Bbox alrededor de un centro con radio (grados). Sin radio → todo el planeta. */
export function centerBounds(center: GeoPoint, radiusDeg?: number): GeoBounds {
	if (radiusDeg === undefined) return { minLng: -180, maxLng: 180, minLat: -90, maxLat: 90 };
	return {
		minLng: clamp(center[0] - radiusDeg, -180, 180),
		maxLng: clamp(center[0] + radiusDeg, -180, 180),
		minLat: clamp(center[1] - radiusDeg, -90, 90),
		maxLat: clamp(center[1] + radiusDeg, -90, 90),
	};
}

/** Bbox mínimo de una geometría GeoJSON. */
export function geometryBounds(geom: GeoJsonGeometry): GeoBounds {
	let minLng = Infinity;
	let maxLng = -Infinity;
	let minLat = Infinity;
	let maxLat = -Infinity;
	const push = (p: GeoPoint): void => {
		minLng = Math.min(minLng, p[0]);
		maxLng = Math.max(maxLng, p[0]);
		minLat = Math.min(minLat, p[1]);
		maxLat = Math.max(maxLat, p[1]);
	};
	switch (geom.type) {
		case 'Point':
			push(geom.coordinates);
			break;
		case 'LineString':
			geom.coordinates.forEach(push);
			break;
		case 'Polygon':
			geom.coordinates.flat().forEach(push);
			break;
	}
	return { minLng, maxLng, minLat, maxLat };
}

function pointOnSegment(p: GeoPoint, a: GeoPoint, b: GeoPoint, eps = 1e-7): boolean {
	const [px, py] = p;
	const [ax, ay] = a;
	const [bx, by] = b;
	const len2 = (bx - ax) ** 2 + (by - ay) ** 2;
	if (len2 < eps) return false;
	const cross = (bx - ax) * (py - ay) - (by - ay) * (px - ax);
	if (Math.abs(cross) > eps) return false;
	const dot = (px - ax) * (bx - ax) + (py - ay) * (by - ay);
	if (dot < -eps) return false;
	return dot <= len2 + eps;
}

/** Punto dentro del anillo (ray casting); la frontera cuenta como dentro. */
export function pointInRing(p: GeoPoint, ring: GeoPoint[]): boolean {
	const n = ring.length;
	let inside = false;
	for (let i = 0, j = n - 1; i < n; j = i++) {
		const [xi, yi] = ring[i];
		const [xj, yj] = ring[j];
		if (pointOnSegment(p, ring[i], ring[j])) return true;
		const intersects = yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi;
		if (intersects) inside = !inside;
	}
	return inside;
}

/**
 * `within`/`intersects` sobre un punto guardado: pertenencia a la geometría.
 * La frontera (`within`) y el punto-sobre-la-geometría (`intersects`) cuentan.
 */
export function geometryContains(geom: GeoJsonGeometry, point: GeoPoint): boolean {
	switch (geom.type) {
		case 'Point':
			return Math.abs(geom.coordinates[0] - point[0]) <= 1e-8 && Math.abs(geom.coordinates[1] - point[1]) <= 1e-8;
		case 'LineString':
			return geom.coordinates.slice(1).some((b, i) => pointOnSegment(point, geom.coordinates[i], b));
		case 'Polygon': {
			if (!pointInRing(point, geom.coordinates[0])) return false;
			for (let i = 1; i < geom.coordinates.length; i += 1) {
				if (pointInRing(point, geom.coordinates[i])) return false;
			}
			return true;
		}
	}
}

const isCoordArray = (value: unknown): value is GeoPoint[] =>
	Array.isArray(value) &&
	value.every(
		(c) => Array.isArray(c) && c.length === 2 && typeof c[0] === 'number' && typeof c[1] === 'number' && isValidCoord(c[0], c[1]),
	);

/**
 * Valida la forma GeoJSON de `within`/`intersects` (R2): estructura, rangos,
 * anillo de Polygon cerrado (misma regla Payload/mongo).
 */
export function validateGeometry(value: unknown): string | undefined {
	if (typeof value !== 'object' || value === null || Array.isArray(value)) {
		return 'la geometría GeoJSON debe ser un objeto { type, coordinates }';
	}
	const geom = value as { type?: unknown; coordinates?: unknown };
	if (typeof geom.type !== 'string') return 'la geometría GeoJSON requiere un campo type';
	switch (geom.type) {
		case 'Point': {
			const c = geom.coordinates;
			if (!Array.isArray(c) || c.length !== 2 || !isValidCoord(c[0] as number, c[1] as number)) {
				return "Point: coordinates debe ser [lng, lat] con lng ∈ [-180,180] y lat ∈ [-90,90]";
			}
			return undefined;
		}
		case 'LineString': {
			if (!Array.isArray(geom.coordinates) || !isCoordArray(geom.coordinates) || geom.coordinates.length === 0) {
				return 'LineString: coordinates debe tener uno o más puntos [lng, lat] válidos';
			}
			return undefined;
		}
		case 'Polygon': {
			const rings = geom.coordinates;
			if (!Array.isArray(rings) || rings.length === 0 || !rings.every(isCoordArray)) {
				return 'Polygon: coordinates debe ser un array de anillos de puntos [lng, lat] válidos';
			}
			if (!rings.every((ring) => ring.length >= 4)) {
				return 'Polygon: cada anillo necesita al menos 4 puntos (cerrado)';
			}
			if (!rings.every((ring) => ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1])) {
				return 'Polygon: cada anillo debe estar cerrado (primer y último punto iguales)';
			}
			return undefined;
		}
		default:
			return `tipo de geometría GeoJSON no soportado: ${String(geom.type)}`;
	}
}