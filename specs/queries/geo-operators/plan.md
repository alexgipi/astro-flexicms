# Plan Geo Operators — FlexiCMS

Análisis de la implementación actual frente al contrato (`spec.md`) y enfoque para completar las brechas.

- **Última actualización:** 2026-09-24
- **Estado:** **implementado (Fase B).** Base: campo `point` (implementado) y operadores `where` (implementados).
- **Prerrequisitos:** `../fields/point/spec.md`, `../where-operators/spec.md`.

## Estado actual (implementado)

- Campo `point` implementado (casting/validación/UI/columna). Postgres: `DOUBLE PRECISION[]`; mongo: GeoJSON `{type:'Point', coordinates:[lng,lat]}` con `2dsphere`.
- Operadores `where` (equals/in/…/like/all/and/or), shorthand, parser REST y nested properties completos (`../where-operators/spec.md`).
- Queries geo implementadas: `near`/`within`/`intersects` en mongo (nativo) y postgres (capa API con reescritura a `in`), integradas en `find`/`count`/`updateMany`/`deleteMany`.

## Brechas frente al contrato (resueltas)

| # | Brecha | Requisito | Resolución |
| --- | --- | --- | --- |
| G1 | `Operator`/`FieldFilter` sin geo | R1 | Tipos geo añadidos (`packages/db/src/types.ts`) + re-export |
| G2 | Sin validación de operandos GeoJSON | R2 | `validateGeoOperand` (puro) en `src/lib/geo-where.ts` + `src/lib/geo.ts` |
| G3 | Mongo guarda `[lng, lat]`, no GeoJSON; sin `2dsphere` | R5/R6 | Storage migrado a GeoJSON + `2dsphere` + operadores nativos (`mongo.ts`) + script de migración |
| G4 | Sort por distancia (near) no cabe en `SortKey` | R4 | `ListOptions.near` con ids ordenados por distancia; postgres `ORDER BY array_position` |
| G5 | Postgres no tiene `near` (haversine) ni geometría | R4/R7 | `near` resuelve con centro → haversine JS sobre candidatos del bbox → orden por ids |
| G6 | `within`/`intersects` con post-filter JS chocan con paginación/count | R7/R8 | Reescritura a `in: [ids]` antes del adaptador; count según contrato |
| G7 | Sin `resolveGeoWhere` (reescritura a `in`) | R9 | `resolveGeoWhere(collectionSlug, where)` integrado en los 4 puntos |

## Enfoque implementado

1. **G1/G2** — Tipos y validación de operandos: `validateGeoOperand(field, operator, operand)` aísla la validación pura; `resolveGeoWhere` valida el árbol y resuelve.
2. **G3** — **Decisión mongo: storage `point` a GeoJSON.** `createTable`/validator (shape GeoJSON), cast en `create`/`update`, normalización en lectura, `2dsphere` si `field.index !== false`. Migración de documentos existentes: `scripts/migrate-point-geojson.ts` (arrays → GeoJSON + `collMod` del validator).
3. **G4** — Ordenación por distancia: en la capa API la resolución de `near` calcula el centro, consulta candidatos por bbox (postgres `geoCandidates`) y ordena por distancia; el adaptador recibe `ListOptions.near = { field, ids }` y en postgres aplica `ORDER BY array_position(ids::text[], id::text)`. `near` sobrescribe el sort explícito (R4).
4. **G5** — Postgres `near`: sin haversine SQL; el orden lo impone el `in` + `array_position` con ids pre-ordenados en JS (equivalente funcional al ORDER BY haversine). Ver desviación abajo.
5. **G6/G7** — `within`/`intersects`:
   - postgres: bbox SQL (`geoCandidates`) → candidatos → test JS (`geometryContains` en `src/lib/geo.ts`) → `in: [ids]` (ids vacíos → sin match).
   - mongo: nativo `$geoWithin`/`$geoIntersects` (o `$nearSphere`) sin reescritura (`nativeGeo: true`).
   - `count` hereda la reescritura → total coherente con `find`.
   - Integración en `find`/`count`/`updateMany`/`deleteMany` justo después de `resolveNestedWhere`.

## Orden seguido

1. Tipos + validación (G1/G2).
2. Mongo: storage GeoJSON + `2dsphere` + operadores nativos (G3, G6-mongo).
3. Postgres: bbox+JS + `resolveGeoWhere` (G4–G7).
4. REST/Local API + verificación (oleadas + scripts).

## Riesgos (resueltos / vigentes)

- **Orden de índices:** `[lng, lat]` es la constante del campo `point`; índice 0 = longitud (mantenido en GeoJSON y en el SQL de `geoCandidates`, `col[1]=lng, col[2]=lat`).
- **Storage mongo:** normalización en lectura — mongo `equals`/`not_equals` recibe el array y se convierte a `$eq`/`$ne` con GeoJSON en `pointOperator`.
- **Paginación del post-filter (postgres):** la reescritura a `in:[ids]` ocurre antes del adaptador, así `limit`/`offset` aplican sobre el conjunto ya filtrado.
- **maxDistance en unidades distintas:** mongo metros (`2dsphere`) vs postgres **grados** (interpretación del operando). Parity de resultado documentada en `spec.md` Pendientes; el script de asserts usa grados.
- **desviación sort `near`:** el plan previó `ORDER BY haversine ASC` en SQL; finalmente el orden lo calcula la capa API (ids ordenados) y postgres lo materializa con `array_position`. Resultado idéntico, sin duplicar la fórmula en SQL.
- Coste de scan bbox sin índice en colecciones grandes postgres: aceptable en el MVP.

## Seguimiento

- Fase B implementada y verificada (tsc + oleadas + `astro build` + `test/fields/geo-operators-test.int.spec.ts`).