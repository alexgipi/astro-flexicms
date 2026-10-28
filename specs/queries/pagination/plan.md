# Plan Pagination — FlexiCMS

Análisis de la implementación actual frente al contrato (`spec.md`).

- **Última actualización:** 2026-09-27
- **Estado:** ejecutado — R1–R17 implementados y verificados (R16–R17 con la Local API).

## Estado actual (implementado: R1–R15)

- `parseQuery` en `src/pages/api/[col].ts` parsea `limit` (default `10`, entero `>= 0`, `Math.min(n, MAX_LIMIT)`), `page` (default `1`, entero `>= 1`), `offset` (extensión), y `pagination` (`pagination=false` → `pagination` off; si no hay `limit`, se fuerza `0`; `limit === 0` → `pagination = false`).
- `paginationMeta(totalDocs, page, limit)` en `src/pages/api/[col].ts` construye la meta completa (totalDocs, limit, totalPages, page, pagingCounter, hasPrevPage, hasNextPage, prevPage, nextPage).
- En `GET`: si `parsed.pagination` es false → `list` sin count y respuesta `{ docs }`; si no → `count` + `list` + `{ ...paginationMeta, docs }`.
- Los adaptadores respetan `limit`/`offset`: postgres `LIMIT`/`OFFSET` (`packages/db/src/postgres.ts`), mongo `cursor.limit`/`cursor.skip` (`packages/db/src/mongo.ts`).
- `count()` en postgres (`SELECT COUNT(*)`) y mongo (`countDocuments`).
- Local API (R16/R17): `find({ collection, limit, page, pagination })` reutiliza `paginationMeta`; `pagination: false` → solo `{ docs }` sin count (`src/lib/local-api/operations.ts`).

## Brechas frente al contrato

Sin brechas: R1–R17 implementados.

## Orden sugerido

R1–R15 (REST) y R16–R17 (Local API) — completado.

## Riesgos

- `pagination: false` + `limit=0` → devolver todos los documentos puede ser pesado en colecciones grandes; es el contrato de Payload.
- El override de `offset` sobre `page` es una extensión; documentar para no romper la meta (si se usa `offset`, la meta de `page`/`totalPages` puede no ser coherente).