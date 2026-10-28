# Plan Select — FlexiCMS

Análisis de la implementación actual frente al contrato (`spec.md`) y enfoque para completar las brechas.

- **Última actualización:** 2026-09-27
- **Estado:** R1–R15 y R17–R22 implementados. REST `select`/`populate`/`defaultPopulate` y `forceSelect` (Collection) + Local API (`find`/`findByID`/`findGlobal` + `populate`), `select` anidado en contenedores (R8) y `filename`/`url` en uploads poblados (R14). Pendiente: R16 (`forceSelect` en Global — Payload no documenta `forceSelect` en Global; se mantiene solo en `Collection`, ver spec.md R15).

## Estado actual (implementado)

- `parseSelect` / `parsePopulate` en `src/lib/select.ts`: bracket notation vía `qs` (`select[title]=true`, `select[address][city]=true`, `populate[pages][slug]=true`), include/exclude por nivel, `select` vacío → `{}`.
- `knownColumns(collection)` en `src/lib/select.ts`: columnas builtin (`id`, `createdAt`, `updatedAt`) + campos de la colección.
- `resolveSelectColumns(known, raw, force)` en `src/lib/select.ts`: `undefined` → sin proyección; `{}` → `['id']`; include/exclude (una hoja `true` anidada también trae su columna); fuerza `id` y `forceSelect`.
- `projectNested` / `projectNestedDocs` en `src/lib/select.ts`: proyección de las sub-claves de `group`/`array`/`blocks` (una sola columna JSONB) antes de `beforeRead`.
- Aplicado en list (`src/pages/api/[col].ts`), find-by-id (`src/pages/api/[col]/[id].ts`) y globals (`src/pages/api/globals/[global].ts`) vía `parseSelect`/`parsePopulate`/`resolveSelectColumns`, y en la Local API (`src/lib/local-api/operations.ts`) que es la ruta real de REST.
- Proyección en BD: postgres lista de columnas en `SELECT` (`packages/db/src/postgres.ts`), mongo `cursor.project` (`packages/db/src/mongo.ts`).
- `defaultPopulate` en `Collection`/`Global` (`src/lib/flexi/types.ts`); resolución al poblar vía `getCollection` en `src/lib/populate.ts`.
- Al poblar, si `select` excluye un campo relación, no se procesa (`src/lib/populate.ts`).
- `finalizeRelated` en `src/lib/populate.ts`: proyección anidada + `addUploadURL` en los docs relacionados; `relateForceSelect` añade `filename` a las colecciones `upload`.

## Brechas frente al contrato

| # | Brecha | Requisito | Impacto |
|---|--------|-----------|---------|
| G1 | ~~`select` anidado en `group`/`array`~~ (resuelto) | R8 | `group`/`array`/`blocks` son una columna JSONB: `coerceSelect` recursivo + `projectNested` en la capa de lectura, aplicado en `find`/`findByID`/`findGlobal` y en `populate` |
| G2 | ~~`defaultPopulate` + uploads: `filename` junto a `url`~~ (resuelto) | R14 | `relateForceSelect` fuerza `filename` y `finalizeRelated` llama `addUploadURL` en los docs poblados |
| G3 | ~~`forceSelect` sin soporte~~ (resuelto, Collection) | R15 | `resolveSelectColumns(known, raw, force)` en `src/lib/select.ts` + `Collection.forceSelect` (`src/lib/flexi/types.ts`) + `relateSelect` (`src/lib/populate.ts`) |
| G4 | ~~No existe la capa Local API~~ (resuelto) | R17–R22 | Capa Local API comparte `parseSelect`/`parsePopulate`/`resolveSelectColumns`/`populate` |

> R16 (`forceSelect` en Global): Payload no documenta `forceSelect` para Global (solo `Collection`, ver spec.md R15); se mantiene pendiente como no soportado por el contrato.

## Enfoque de implementación

- **G1/R8 (hecho)**: `group`/`array`/`blocks` son una única columna JSONB, así que no hay dotted paths que proyectar en SQL. El recorte fino ocurre en la capa de lectura (`projectNested`), antes de `beforeRead`, y comparte helper con `populate`. Decisión de diseño: el include/exclude se decide por nivel y las filas de `array` conservan su posición aunque queden vacías.
- **G2/R14 (hecho)**: al poblar una colección `upload`, `filename` entra en la proyección (sin él `url` sería `null`) y `addUploadURL` materializa `url`/`sizes`; `storageKey`/`storageAdapter` se van en `stripHiddenFields`.
- **G3/R15 (hecho)**: `Collection.forceSelect` → `resolveSelectColumns(known, raw, force)`; aplicado en find/findByID y en `relateSelect` (poblaciones de relaciones).
- **G4/R17–R22 (hecho)**: capa Local API (`find`/`findByID`/`findGlobal`) reutilizando `parseSelect`/`parsePopulate`/`resolveSelectColumns` y `populate`; REST delega en la Local API.

## Orden sugerido

1. R1–R7, R9–R13 — completado.
2. G1 y G2 — completados (con los campos `group`/`array`/`blocks`/`upload`).
3. G3 y G4 → resueltos con la capa de hooks + Local API (ambas completadas).
4. Pendiente: R16 (`forceSelect` en `Global`), si se decide apartarse de Payload.

## Riesgos

- Cambiar `resolveSelectColumns` afecta a las tres rutas; mantener `id` forzado y el comportamiento include/exclude.
- Con `select` que excluye un campo relación, no poblar ese campo (ya cubierto en `populate.ts`).
- La proyección anidada es una segunda pasada en JS: si se añade un tipo de contenedor nuevo hay que extender `projectValue` en `src/lib/select.ts`.