# Spec Geo Operators — FlexiCMS

- **Referencia:** `docs/fields/point.md` (Payload) y `docs/queries/overview.mdx` (Payload)
- **Ámbito:** operadores espaciales `near`, `within` e `intersects` sobre campos `point`: tipado, validación de operandos GeoJSON, traducción en los adaptadores (postgres + mongo), ordenación por distancia de `near`, índices geo, y exposición en REST / Local API.
- **Última actualización:** 2026-09-24
- **Estado:** **implementado y verificado (tsc + oleadas + build + `test/fields/geo-operators-test.int.spec.ts`).** Base: `../fields/point/spec.md` (campo `point` implementado) y `../where-operators/spec.md` (gramática `where`, parser REST, nested properties).
- **Extiende:** `../queries/geo-nested/spec.md` — los mismos operadores sobre `point` anidados en `group`/`array`/`blocks` (dot notation).
- **Depende de:** `../fields/point/spec.md`, `../where-operators/spec.md`, `../pagination/spec.md`, `../local-api/spec.md`.

## Contexto

El campo `point` guarda `[lng, lat]` (índice 0 = longitud; ver riesgo de orden en `../fields/point/plan.md`). Payload expone queries geo:

- **`near`** — puntos a una distancia de un centro; los documentos vuelven **ordenados por distancia** (más cercanos primero). Acepta un centro (GeoJSON `Point` o `[lng, lat]`) y un `maxDistance` opcional.
- **`within`** — puntos **dentro** de una geometría GeoJSON (frontera incluida).
- **`intersects`** — puntos que **intersecan** una geometría GeoJSON.

Hoy la Local API resuelve estos operadores: mongo los traduce a `$nearSphere`/`$geoWithin`/`$geoIntersects` (storage GeoJSON), y postgres los resuelve en la capa API (bbox + test JS → `in:[ids]`).

## Requisitos

### R1 — Tipos (`packages/db/src/types.ts`)

- Añadir a `Operator`: `'near' | 'within' | 'intersects'`.
- Añadir a `FieldFilter`:

```ts
near?: {
  point: [lng, lat] | { type: 'Point'; coordinates: [lng, lat] };
  maxDistance?: number; // en la unidad del punto (grados en postgres; metros en mongo 2dsphere)
};
within?: GeoJsonGeometry;
intersects?: GeoJsonGeometry;

type GeoJsonGeometry =
  | { type: 'Point'; coordinates: [number, number] }
  | { type: 'LineString'; coordinates: [number, number][] }
  | { type: 'Polygon'; coordinates: [number, number][][] };
```

### R2 — Validación de operandos (400 claro)

- El campo objetivo debe ser `type: 'point'` (si no lo es → 400 `El operador 'X' solo aplica a campos point`).
- Centro de `near`: `[lng, lat]` (2 números) o GeoJSON `Point`; `lat ∈ [-90,90]`, `lng ∈ [-180,180]`.
- `maxDistance` número ≥ 0.
- `within`/`intersects`: geometría GeoJSON con estructura y coordenadas válidas; anillo de `Polygon` **cerrado** (primer y último punto iguales) — misma regla que Payload/mongo.
- Validación en `src/lib/geo-where.ts` (crece su `resolveGeoWhere`).

### R3 — Semántica (parity Payload)

- `near` → orden ascendente por distancia al centro; `maxDistance` filtra el radio.
- `within` → el punto está dentro o en la frontera de la geometría.
- `intersects` → para un punto guardado, equivale a pertenencia a la geometría (Point/LineString/Polygon).

### R4 — Ordenación de `near`

- `near` **sustituye** el sort por defecto (`createdAt desc`) por distancia ascendente. Choca con la abstracción actual de `SortKey` (solo `field` + `direction`): decisión de diseño — añadir soporte de sort por expresión/lista de IDs en `list()`.
- postgres: `ORDER BY <distancia haversine> ASC`.
- mongo: `$nearSphere` devuelve ya ordenado por distancia.

### R5 — Índices geo

- **Mongo:** requiere un índice espacial. La storage actual de `point` (array BSON `[lng, lat]`, `specs/fields/point/spec.md` Desviaciones) no es compatible con `2dsphere` (requiere GeoJSON `{type:'Point', coordinates}`). **Decisión de esta spec:** migrar `point` en mongo a GeoJSON y crear `2dsphere` en `ensureIndexes` (con `field.index: false` → sin índice, warning explícito si se usa geo). La API sigue exponiendo `[lng, lat]` (format en lectura + bsonType/validator + cast en escritura).
- **Postgres:** columna `DOUBLE PRECISION[]`. `near` puede usar un índice del build de bbox cuando aplique; `within`/`intersects` usan prefilter bbox. Evaluar `GIST` sobre `(col[0], col[1])` o `POINT` → documentar la decisión.

### R6 — Adaptador Mongo

- `near` → `{ $nearSphere: { $geometry: { type: 'Point', coordinates }, $maxDistance } }`.
- `within` → `{ $geoWithin: { $geometry } }`.
- `intersects` → `{ $geoIntersects: { $geometry } }`.

### R7 — Adaptador Postgres (columna `DOUBLE PRECISION[]`)

- `near` → haversine en SQL sobre `col[0]`/`col[1]` + `ORDER BY` (R4); sin `distance_km` en API (Payload no lo expone por defecto).
- `within`/`intersects` → resolver en la **capa API** (patrón de `resolveNestedWhere`), no en el adaptador:
  1. Calcular el **bounding box** de la geometría → SQL `col[0] BETWEEN :minLng AND :maxLng AND col[1] BETWEEN :minLat AND :maxLat`.
  2. Recuperar candidatos (ids + coords).
  3. Test exacto en JS: ray casting (point-in-polygon), segmento mínimo para `LineString`, igualdad para `Point`.
  4. Reescribir el `where` a `{ campo: { in: [ids] } }` — los ids vacíos → `in: []` (sin match), igual que nested-where.
- El post-filter debe respetar **paginación y count** (limitar/filtrar antes del `LIMIT`).

### R8 — Coherencia de `count`

- `count` hereda la reescritura de R7 (`in: [ids]`) y el filtro nativo de R6; el total debe coincidir con `find` (sin paginar).

### R9 — Capa API y resolución (join de R7)

- `src/lib/geo-where.ts`: `resolveGeoWhere(collectionSlug, where)` reemplaza a `validateGeoOperators` (que ya valida); reescribe operadores geo **después** de `resolveNestedWhere` en `find`/`count`/`updateMany`/`deleteMany` (`operations.ts`).
- Compatible con `and`/`or`: resolver cada sub-árbol; condiciones no-geo intactas.

### R10 — REST y Local API

- `parseWhere` ya traslada los operandos (no hay whitelist) → solo falta tipado + resolución aguas abajo. Ejemplos:

```txt
# near (JSON)
GET /api/posts?where={"location":{"near":{"point":[-3.70379,40.41678],"maxDistance":100}}}
# near (qs Payload)
GET /api/posts?where[location][near][point][0]=-3.70379&where[location][near][point][1]=40.41678&where[location][near][maxDistance]=100
# within (Polygon)
GET /api/posts?where={"location":{"within":{"type":"Polygon","coordinates":[[[9,19],[9,21],[11,21],[11,19],[9,19]]]}}}
# intersects (LineString)
GET /api/posts?where={"location":{"intersects":{"type":"LineString","coordinates":[[9,19],[11,21]]}}}
```

- Local API: `find`/`count` reciben el mismo `where`; REST delega.

## Criterios de aceptación (Definition of Done)

- [x] `near`/`within`/`intersects` en `Operator` y `FieldFilter` (`packages/db/src/types.ts`).
- [x] Validación de operandos (forma GeoJSON, rangos, `maxDistance`, campo `point`) → 400 claro.
- [x] Mongo: storage `point` a GeoJSON + índice `2dsphere` + `$nearSphere`/`$geoWithin`/`$geoIntersects`; API sigue en `[lng, lat]`.
- [x] Postgres: `near` ordenado por distancia (ids ordenados + `array_position`); `within`/`intersects` con prefilter bbox + test JS y reescritura a `in`; paginación/count coherentes.
- [x] `resolveGeoWhere` integrado en `find`/`count`/`updateMany`/`deleteMany`; compatible con `and`/`or` y joins.
- [x] REST (JSON + query-string Payload) y Local API con la misma semántica.
- [x] Verificación: asserts por adapter (scripts) + round-trip REST documentado.

## Pendientes / desviaciones

- `maxDistance` de mongo es en metros (`2dsphere`); en postgres se interpreta en grados (implementado como está; parity de resultado sería un batch RMSE — no notificado).
- **Orden de `near` en postgres:** en lugar de `ORDER BY haversine ASC` en SQL (R7/R4), la capa API pre-ordena los ids por distancia y postgres los materializa con `ORDER BY array_position(ids::text[], id::text)`. Resultado equivalente; sin `distance_km` en el doc.
- No hay `distance` calculada en el doc de respuesta (no es Parity Payload por defecto).
- `localized`/`i18n` no aplican (sin soporte, `../rest-api/spec.md` R17).