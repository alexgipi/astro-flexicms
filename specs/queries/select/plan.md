# Plan Select — FlexiCMS

Análisis de la implementación actual frente al contrato (`spec.md`) y enfoque para completar las brechas.

- **Última actualización:** 2026-09-21
- **Estado implementado**: REST `select`/`populate`/`defaultPopulate` y `forceSelect` (Collection) + Local API (`find`/`findByID`/`findGlobal` + `populate`). Pendientes: R8 (group/array), R14 (upload, `defaultPopulate` de upload) y R16 (`forceSelect` en Global — Payload no documenta `forceSelect` en Global; se mantiene solo en `Collection`, ver spec.md R15).

## Estado actual (implementado)

- `parseSelect` / `parsePopulate` en `src/lib/select.ts`: bracket notation vía `qs` (`select[title]=true`, `populate[pages][slug]=true`), modo include/exclude, `select` vacío → `{}`.
- `knownColumns(collection)` en `src/lib/select.ts`: columnas builtin (`id`, `createdAt`, `updatedAt`) + campos de la colección.
- `resolveSelectColumns(known, raw)` en `src/lib/select.ts`: `undefined` → sin proyección; `{}` → `['id']`; include/exclude; fuerza `id` siempre.
- Aplicado en list (`src/pages/api/[col].ts`), find-by-id (`src/pages/api/[col]/[id].ts`) y globals (`src/pages/api/globals/[global].ts`) vía `parseSelect`/`parsePopulate`/`resolveSelectColumns`.
- Proyección en BD: postgres lista de columnas en `SELECT` (`src/lib/db/postgres.ts`), mongo `cursor.project` (`src/lib/db/mongo.ts`).
- `defaultPopulate` en `Collection`/`Global` (`src/lib/flexi/types.ts`); resolución al poblar vía `getCollection` en `src/lib/populate.ts`.
- Al poblar, si `select` excluye un campo relación, no se procesa (`src/lib/populate.ts`).

## Brechas frente al contrato

| # | Brecha | Requisito | Impacto |
|---|--------|-----------|---------|
| G1 | `select` anidado en `group`/`array` no existe | R8 | Requiere los campos `group`/`array` |
| G2 | `defaultPopulate` + uploads: `filename` junto a `url` | R14 | Requiere el campo `upload` |
| G3 | ~~`forceSelect` sin soporte~~ (resuelto, Collection) | R15 | `resolveSelectColumns(known, raw, force)` en `src/lib/select.ts` + `Collection.forceSelect` (`src/lib/flexi/types.ts`) + `relateSelect` (`src/lib/populate.ts`) |
| G4 | ~~No existe la capa Local API~~ (resuelto) | R17–R22 | Capa Local API comparte `parseSelect`/`parsePopulate`/`resolveSelectColumns`/`populate` |

> R16 (`forceSelect` en Global): Payload no documenta `forceSelect` para Global (solo `Collection`, ver spec.md R15); se mantiene pendiente como no soportado por el contrato.

## Enfoque de implementación

- **G1/R8**: al crear `group`/`array`, ampliar `parseSelect`/`resolveSelectColumns` y la proyección de ambos adaptadores para dotted paths.
- **G2/R14**: al crear `upload`, incluir `filename` en el select al poblar con `defaultPopulate` (si `url` está).
- **G3/R15 (hecho)**: `Collection.forceSelect` → `resolveSelectColumns(known, raw, force)`; aplicado en find/findByID y en `relateSelect` (poblaciones de relaciones).
- **G4/R17–R22 (hecho)**: capa Local API (`find`/`findByID`/`findGlobal`) reutilizando `parseSelect`/`parsePopulate`/`resolveSelectColumns` y `populate`; REST delega en la Local API.

## Orden sugerido

1. R1–R7, R9–R13 — completado.
2. G1 → con `group`/`array`. G2 → con `upload`.
3. G3 y G4 → resueltos con la capa de hooks + Local API (ambas completadas).

## Riesgos

- Cambiar `resolveSelectColumns` afecta a las tres rutas; mantener `id` forzado y el comportamiento include/exclude.
- Con `select` que excluye un campo relación, no poblar ese campo (ya cubierto en `populate.ts`).