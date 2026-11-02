# Tasks Pagination — FlexiCMS

Checklist de ejecución. Ver `plan.md` para el enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-09-21
- **Estado: R1–R17 implementadas ✔** (R16/R17 verificadas con la Local API)

## Fase 1 — Controles de paginación (R1–R5)

- [x] `limit` en REST (`?limit=N`) — default `10`, entero `>= 0`, tope `MAX_LIMIT = 100` (`src/pages/api/[col].ts`)
- [x] `page` en REST (`?page=N`) — default `1`, entero `>= 1`; se traduce a offset internamente
- [x] `pagination=false` — desactiva cálculos de paginación y la consulta de count; si `limit` es positivo, se respeta; si no se especifica `limit`, devuelve todos los documentos
- [x] `limit: 0` → devuelve todos los documentos y desactiva la paginación automáticamente (según contrato de Payload); la respuesta es solo `{ docs }` sin meta
- [x] Paginación automática en `find` de colecciones (`/api/{col}`) — responde `{ docs, ...meta }`

### Archivos implicados

- `src/pages/api/[col].ts` (`parseQuery`, `paginationMeta`, GET)
- `packages/db/src/postgres.ts`, `packages/db/src/mongo.ts` (`list` respeta `limit`/`offset`)

## Fase 2 — Respuesta paginada (R6–R13)

- [x] `docs` — array de documentos de la colección
- [x] `totalDocs` — total de documentos disponibles (resultado de `COUNT`)
- [x] `limit` — límite de la query (default `10`)
- [x] `totalPages` — páginas totales según `limit`; `0` si no hay documentos (`totalPages = totalDocs === 0 ? 0 : ceil(...)`)
- [x] `page` — página actual
- [x] `pagingCounter` — número del primer documento de la página actual (`(page - 1) * limit + 1`)
- [x] `hasPrevPage` / `hasNextPage` — booleano si existe página anterior / siguiente
- [x] `prevPage` / `nextPage` — número de página; `null` si no existe

### Archivos implicados

- `paginationMeta` en `src/pages/api/[col].ts`

## Fase 3 — Rendimiento (R14/R15)

- [x] `limit` bajo para queries puntuales (ej. `limit=1` sobre un campo único como `slug`) — reduce filas devueltas
- [x] `pagination: false` evita la consulta de count (overhead de paginación) y elimina la meta de respuesta (totalDocs, totalPages, hasPrev/Next, etc.)

## Fase 4 — Local API (R16/R17) ✔

- [x] `find({ collection, limit, page, pagination })` — reutiliza `paginationMeta` (`src/lib/local-api/operations.ts`); `pagination:false` → solo `{ docs }` sin count
- [x] `findByID` y globals — single doc, sin paginación (no requieren estos controles)

> Verificado en `test/local-api/local-api-test.int.spec.ts` (65/65): `pagination:false` sin meta; `find` con `page`/`limit` mantiene meta.

## Notas de verificación

- Seed con 21 posts (`scripts/seed.mjs`) → `GET /api/posts` devuelve 3 páginas; `limit=0` y `pagination=false` devuelven los 21 en `docs`.
- Con `offset` + `page` juntos, prevalece `offset` (extensión).