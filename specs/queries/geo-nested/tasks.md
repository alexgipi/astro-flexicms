# Tasks Geo Nested — FlexiCMS

Checklist de ejecución. Ver `plan.md` para el enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-10-14
- **Estado:** Implementado; integración anidada verificada históricamente, pero sin test E2E activo desde que se retiró el fixture `places`.
- **Base:** geo top-level implementado (`../geo-operators/`) y contenedores `group`/`array`/`blocks` implementados.

## Fase 1 — Traversal de paths (`src/lib/layout.ts`) + helpers (`src/lib/geo.ts`)

- [x] `flattenFieldPaths(fields, prefix?)` → `{ path, field, container }[]`:
  - [x] `group` → desciende `path.field.name`.
  - [x] `array` → desciende a sus subfields (path por fila).
  - [x] `blocks` → usa `resolveBlocks(field)` (blockReferences ok) y desciende por `fields` (path sin blockType).
  - [x] `row`/`collapsible`/`tabs` → transparentes como `flattenContainerFields`.
  - [x] Incluye top-level (path = `field.name`).
- [x] `getAtPath(doc, path): unknown[]` (todas las ocurrencias: una para group/top-level; una por ítem para array/blocks).
- [x] `mapAtPath(doc, path, fn)` — variante mutante de `getAtPath` (usada por el adaptador Mongo para conversion en escritura/lectura).

### Archivos implicados

- `src/lib/layout.ts`
- `src/lib/geo.ts` (reutiliza `toGeoPoint`/`geometryContains`)

## Fase 2 — `resolveNestedWhere` distingue contenedor / relación (`src/lib/nested-where.ts`)

- [x] Primer segmento `relationship` → flujo actual (R21–R24).
- [x] Primer segmento `group`/`array`/`blocks` con leaf `point` → key intacta.
- [x] Contenedor con leaf **no-point** → 400 claro (`El path 'X' no apunta a un campo point; geo solo aplica a campos point anidados`).
- [x] Primer segmento sin relación ni contenedor → 400 actual (`Campo no relacional para nested property`).
- [x] Extender navegación de paths por bloques (`findFieldByPath` en `src/lib/flexi/config-helpers.ts`, con `resolveBlocks`).

### Archivos implicados

- `src/lib/nested-where.ts`
- `src/lib/flexi/config-helpers.ts`

## Fase 3 — `resolveGeoWhere` con paths anidados (`src/lib/geo-where.ts`)

- [x] `pointFields` desde `flattenFieldPaths(collection.fields)` (map por `path`).
- [x] Quitar el 400 duro de `key.includes('.')` en Postgres.
- [x] Fetch de candidatos JS para paths anidados: `db.list({ where: { root: { exists: true } }, select: [root] })` → `getAtPath` → bbox → test exacto.
- [x] `near`: ids ordenados por la mínima distancia por doc; `near.ids` + `array_position`.
- [x] `within`/`intersects`: coincide si **cualquier** ocurrencia cumple `geometryContains`.
- [x] Mongo: key dotted intacta; `near.field` = key dotted.
- [x] `count` hereda (sin cambios de wiring).

### Archivos implicados

- `src/lib/geo-where.ts`
- `src/lib/layout.ts` (fetch de candidatos usa `getAtPath`)

## Fase 4 — Mongo storage GeoJSON anidado + índices (`packages/db/src/mongo.ts`)

- [x] `storedPoints`/`normalizePoint` recorren paths (por path del `flattenFieldPaths` con names) → convierten cada ocurrencia a GeoJSON (escritura) y a `[lng,lat]` (lectura).
- [x] `ensureIndexes`: `2dsphere` sobre cada path dotted (respetando `field.index !== false`).
- [x] Round-trip validado por código (lectura siempre `[lng, lat]`).
- [x] ⚠️ **Sin asserts E2E** (decisión: fuera de alcance; ver spec.md Pendientes).

### Archivos implicados

- `packages/db/src/mongo.ts`

## Fase 5 — Verificación

- [x] Verificación histórica (12/12 PASS, Postgres vía REST + Local API; el script se retiró al desaparecer el fixture `places` de la configuración activa):
  - [x] `group.subfield` (`address.location`) con `near`/`within`.
  - [x] `array.subfield` (`services.location`) con `near` (múltiples ítems: cualquiera coincide; orden por el punto más cercano).
  - [x] `blocks.subfield` (`layout.location`) con `within` e `intersects` (LineString).
  - [x] Anidación de contenedores (`address.branches.location` = `group > array`) con `near`.
  - [x] `and` combinando paths anidados distintos (`address.location` + `services.location`).
  - [x] `count` == `find` (con `near` anidado).
  - [x] 400 con leaf no-point (`address.street`).
  - [x] REST query-string Payload (`where[address.location][near]...`) — Local API con el mismo `Where`.
- [x] `tsc --noEmit` + oleadas (point/group/array/blocks) + `astro build`.
  - ⚠️ `oleada-a-check.ts` falla **preexistente** (group `address` de `posts` con `zone`/`zone_2` required, no commiteado) — ajeno a geo-nested.
- [x] Docs: nota en `docs/querying-documents.md`; referencias cruzadas en `specs/queries/geo-operators/spec.md` y `specs/queries/where-operators/spec.md`.
- [x] Actualizar este tasks.md y el estado de `spec.md`/`plan.md` a **implementado**.

## Fuera de alcance (MVP)

- `blockType` como filtro en el path (path aplica a cualquier bloque que lo declare).
- Otros types anidados (text/number/... con operadores no-geo sobre contenedores).
- Validator `$jsonSchema` de GeoJSON dentro de subdocumentos Mongo.
- PostGIS/GIST para anidados en Postgres.
- Asserts E2E con `mongoAdapter` (implementación por código + `tsc`; ver spec.md Pendientes).
