import assert from "node:assert/strict";
import config from "../../flexicms.config";
import { validateConfig } from "@flexicms/core/flexi/config-helpers";
import { sanitizeFields } from "@flexicms/core/flexi/client-field";
import { buildPatch, castValue, emptyValue } from "@flexicms/core/casting";
import { defaultValidateType, validateFieldsData } from "@flexicms/core/validation";
import { toNestedFieldMeta } from "@flexicms/core/admin/form-meta";
import { flattenContainerFields } from "@flexicms/core/layout";
import {
  collectErrors,
  formatDraftValue,
  serializeDraftValue,
} from "@flexicms/core/admin/field-form";
import { validateGeoOperand } from "@flexicms/core/geo-where";
import { centerBounds, geometryContains, greatCircleDeg, geometryBounds, toGeoPoint } from "@flexicms/core/geo";

const posts = config.collections.find((c) => c.slug === "posts");
assert.ok(posts, "colección posts existe");
const location = flattenContainerFields(posts.fields).find((f) => f.name === "location") as any;
assert.ok(location, "campo location existe (demo point en posts)");
assert.equal(location.type, "point");

// 1. config válida con el punto
const errors = validateConfig(config);
assert.deepEqual(errors, [], `validateConfig sin errores: ${errors.join("; ")}`);

// 2. sanitize + toNestedFieldMeta
const sanitized = sanitizeFields(posts.fields);
const loc = flattenContainerFields(sanitized).find((f: any) => f.name === "location") as any;
assert.equal(loc.type, "point");
assert.equal(loc.label, "Ubicación");
assert.equal(loc.admin?.description, "Coordenadas [longitud, latitud]");
const meta = await toNestedFieldMeta(loc);
assert.equal(meta.type, "point");
assert.equal(meta.label, "Ubicación");

// 3. castValue: normalización y formas de entrada
assert.deepEqual(castValue("point", [2.35, 48.85]), [2.35, 48.85]);
assert.deepEqual(castValue("point", { lon: 2.35, lat: 48.85 }), [2.35, 48.85]);
assert.deepEqual(castValue("point", { lng: 2.35, lat: 48.85 }), [2.35, 48.85]);
assert.deepEqual(castValue("point", ["2.35", "48.85"]), [2.35, 48.85]);
assert.equal(castValue("point", null), null);
assert.equal(castValue("point", ""), null);
assert.equal(castValue("point", ["", ""]), null, "strings vacíos no deben castear a [0,0]");
assert.equal(castValue("point", "no-es-punto"), null);
assert.equal(castValue("point", [1]), null);
assert.equal(emptyValue({ type: "point", name: "p" } as any), null);

// 4. buildPatch: objeto normalizado a [lng, lat]
assert.deepEqual(buildPatch(posts, { location: { lon: 2.35, lat: 48.85 } }).location, [2.35, 48.85]);
assert.deepEqual(buildPatch(posts, { location: [11.5, 50] }).location, [11.5, 50]);
assert.equal(buildPatch(posts, { location: "malo" }).location, null);

// 5. validación de tipo (server): required + formato + rangos
const requiredLoc = { ...loc, required: true };
assert.equal(
  defaultValidateType(requiredLoc, null),
  "El campo Ubicación es obligatorio",
);
assert.equal(defaultValidateType(requiredLoc, [2.35, 48.85]), true);
assert.equal(defaultValidateType(loc, [2.35, 90]), true, "lat 90 permitida");
assert.equal(defaultValidateType(loc, [180, 48.85]), true, "lng 180 permitida");
assert.equal(
  defaultValidateType(loc, [2.35, 91]),
  "El campo Ubicación tiene una latitud fuera de rango (-90..90)",
);
assert.equal(
  defaultValidateType(loc, [181, 48.85]),
  "El campo Ubicación tiene una longitud fuera de rango (-180..180)",
);
assert.equal(
  defaultValidateType(loc, [2.35]),
  "El campo Ubicación debe ser [longitud, latitud]",
);
assert.equal(
  defaultValidateType(loc, ["abc", "def"]),
  "El campo Ubicación debe contener números válidos",
);

// 5b. validateFieldsData lo propaga por colección
const dataErrors = validateFieldsData(
  sanitized,
  { title: "T", slug: "t", location: [2.35, 200] },
  { data: {}, operation: "create" },
);
assert.ok(
  dataErrors.some((e: any) => e.field === "location"),
  `location fuera de rango debe fallar: ${JSON.stringify(dataErrors)}`,
);

// 6. round-trip draft (cliente)
const fmt = {
  stringify: (v: unknown) => (v === null || v === undefined ? "" : String(v)),
  resolveDefault: (v: unknown) => (v === null || v === undefined ? "" : String(v)),
};
const draft = formatDraftValue(meta, [2.35, 48.85], "edit", fmt, false);
assert.deepEqual(draft, [2.35, 48.85]);
assert.equal(formatDraftValue(meta, null, "edit", fmt, false), null);
assert.deepEqual(serializeDraftValue(meta, [2.35, 48.85]), [2.35, 48.85]);
assert.equal(serializeDraftValue(meta, null), null);

// 6b. defaultValue en create (objeto se normaliza a [lng, lat])
const withDefault = { ...meta, defaultValue: { lon: 3.7, lat: 40.41 } } as any;
assert.deepEqual(
  formatDraftValue(withDefault, undefined, "create", fmt, true),
  [3.7, 40.41],
  "defaultValue {lon,lat} normalizado en create",
);

// 6c. collectErrors cliente: punto requerido y vacío falla; lleno no
const requiredMeta = { ...meta, required: true } as any;
const emptyErrors = collectErrors(
  [requiredMeta],
  { location: null },
  { mode: "edit", root: { location: null }, event: "submit" },
);
assert.ok(emptyErrors["location"], `point requerido vacío debe fallar: ${JSON.stringify(emptyErrors)}`);
const fullErrors = collectErrors(
  [requiredMeta],
  { location: [2.35, 48.85] },
  { mode: "edit", root: { location: [2.35, 48.85] }, event: "submit" },
);
assert.ok(!fullErrors["location"], `point válido no debe fallar: ${JSON.stringify(fullErrors)}`);

// 7d. operadores geo (specs/queries/geo-operators): validación de operandos + resolución
const POINT = { type: "point" } as { type: string };
const TEXT = { type: "text" } as { type: string };
const polygon = [ [9, 19], [9, 21], [11, 21], [11, 19], [9, 19] ];
assert.equal(validateGeoOperand(POINT, "near", { point: [2.35, 48.85], maxDistance: 5 }), undefined, "near centro array válido");
assert.equal(validateGeoOperand(POINT, "near", { point: { lon: 2.35, lat: 48.85 } }), undefined, "near centro {lon,lat}");
assert.equal(validateGeoOperand(POINT, "near", { point: { type: "Point", coordinates: [2.35, 48.85] } }), undefined, "near centro GeoJSON");
assert.equal(validateGeoOperand(POINT, "within", { type: "Polygon", coordinates: [polygon] }), undefined, "polygon cerrado válido");
assert.equal(validateGeoOperand(POINT, "intersects", { type: "LineString", coordinates: [[9, 19], [11, 21]] }), undefined, "linestring válido");
assert.equal(validateGeoOperand(POINT, "near", { point: [200, 0] }), "near: coordenadas fuera de rango (lat ∈ [-90,90], lng ∈ [-180,180]) — recibido [200, 0]", "lng fuera de rango");
assert.equal(validateGeoOperand(POINT, "near", { point: [0, 91] }), "near: coordenadas fuera de rango (lat ∈ [-90,90], lng ∈ [-180,180]) — recibido [0, 91]", "lat fuera de rango");
assert.equal(validateGeoOperand(POINT, "near", { point: [2.35, 48.85], maxDistance: -1 }), "near: maxDistance debe ser un número >= 0", "maxDistance negativo");
assert.equal(validateGeoOperand(POINT, "within", { type: "Polygon", coordinates: [[[0, 0], [0, 1], [1, 1], [1, 0]]] }), "Polygon: cada anillo debe estar cerrado (primer y último punto iguales)", "anillo abierto");
assert.equal(validateGeoOperand(TEXT, "near", { point: [2.35, 48.85] }), "El operador 'near' solo aplica a campos point", "campo no point");
assert.equal(validateGeoOperand(undefined as any, "intersects", { type: "Point", coordinates: [0, 0] }), "El operador 'intersects' solo aplica a campos point", "campo desconocido");

// 7e. matemática geo (resolución postgres: near/within/intersects)
const A: [number, number] = [-3.70379, 40.41678];
const B: [number, number] = [2.35222, 48.85661];
assert.ok(Math.abs(greatCircleDeg(A, B) - 9.468) < 0.01, `distancia esférica Madrid-París ~9.47°: ${greatCircleDeg(A, B)}`);
assert.deepEqual(toGeoPoint({ lng: -3.7, lat: 40.4 }), [-3.7, 40.4]);
assert.deepEqual(centerBounds(A, undefined), { minLng: -180, maxLng: 180, minLat: -90, maxLat: 90 }, "bbox sin radio = planeta");
const bbox = centerBounds(A, 1);
assert.equal(bbox.minLng, -4.70379);
assert.equal(bbox.maxLng, -2.70379);
const kid: [number, number] = [10.5, 20];
assert.equal(geometryContains({ type: "Polygon", coordinates: [polygon] } as any, kid), true, "punto dentro del polygon");
assert.equal(geometryContains({ type: "Polygon", coordinates: [polygon] } as any, [-70, 60]), false, "punto fuera del polygon");
assert.equal(geometryContains({ type: "LineString", coordinates: [[9, 19], [11, 21]] } as any, [10, 20]), true, "punto sobre la LineString");
assert.equal(geometryContains({ type: "LineString", coordinates: [[9, 19], [11, 21]] } as any, [10, 22]), false, "punto fuera de la LineString");
assert.equal(geometryContains({ type: "Point", coordinates: [10, 20] } as any, [10, 20]), true, "punto igual al Point");
assert.deepEqual(geometryBounds({ type: "Polygon", coordinates: [polygon] } as any).minLat, 19);

console.log("OK: oleada point asserts pasan");