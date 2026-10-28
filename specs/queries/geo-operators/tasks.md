# Tasks Geo Operators — FlexiCMS

Checklist de ejecución. **Implementado (Fase B).** Ver `plan.md` para el enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-09-24
- **Estado:** 5/5 fases completadas (29 ítems). Base: campo `point` (implementado) y operadores `where` (implementados).

## Fase 1 — Tipos y validación

- [x] `Operator` += `near`/`within`/`intersects` (`packages/db/src/types.ts`)
- [x] `FieldFilter` += `near`/`within`/`intersects` + tipo `GeoJsonGeometry`
- [x] Validación de operandos en `src/lib/geo-where.ts` (campo `point`, forma GeoJSON, rangos `lat`/`lng`, `maxDistance >= 0`, anillo de Polygon cerrado) → 400 claro
- [x] Re-export de los nuevos tipos desde `src/lib/flexi/index.ts`

### Archivos implicados

- `packages/db/src/types.ts`
- `src/lib/geo-where.ts`
- `src/lib/flexi/index.ts`

## Fase 2 — Mongo (storage GeoJSON + 2dsphere + nativo)

- [x] Migrar storage de `point` a GeoJSON `{type:'Point', coordinates:[lng,lat]}` (validator/`createTable`, cast en `create`/`update`, normalización a `[lng,lat]` en lectura)
- [x] `2dsphere` en `ensureIndexes` cuando `field.type === 'point'` (salvo `index: false`)
- [x] `near` → `$nearSphere` (+ `$maxDistance`)
- [x] `within` → `$geoWithin` / `intersects` → `$geoIntersects`

### Archivos implicados

- `packages/db/src/mongo.ts`
- Migración de documentos existentes (script `scripts/migrate-point-geojson.ts`)

## Fase 3 — Postgres (haversine + bbox + JS)

- [x] `near` → ORDER BY distancia sobre `col[0]`/`col[1]` (soporte de sort por distancia en `list()` — implementado como `ORDER BY array_position(ids::text[], id::text)` con el orden calculado en la capa API; ver desviación en `plan.md`)
- [x] `within`/`intersects` → prefilter bbox SQL + test JS (ray casting / segmento / igualdad) — `DatabaseAdapter.geoCandidates` en `postgres.ts`
- [x] `resolveGeoWhere` en capa API: reescritura a `{ campo: { in: [ids] } }`, ids vacíos → sin match
- [x] `count` con la misma reescritura (coherente con `find`)

### Archivos implicados

- `packages/db/src/postgres.ts`
- `src/lib/geo-where.ts`

## Fase 4 — Integración API

- [x] `resolveGeoWhere` tras `resolveNestedWhere` en `find`/`count`/`updateMany`/`deleteMany` (`operations.ts`)
- [x] Compatible con `and`/`or` y sub-árboles; condiciones no-geo intactas
- [x] REST: ejemplos JSON y query-string Payload verificados en `GET /api/posts` (+ `count`)

## Fase 5 — Verificación

- [x] Asserts por adapter: `near` ordenado, `within`/`intersects` (punto dentro/fuera de Polygon, sobre LineString), `maxDistance`, `count` == `find`, paginación
- [x] `{lon:..., lat:...}` y `[lng, lat]` en el centro de `near`
- [x] Error 400 para operando inválido (geometría mal formada, campo no `point`, `maxDistance` negativo)