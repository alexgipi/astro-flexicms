# Plan Pagination — FlexiCMS

Análisis de la implementación actual frente al contrato (`spec.md`).

- **Última actualización:** 2026-09-09
- **Estado: ejecutado** — R1–R15 implementados y verificados. Pendiente: R16–R17 (Local API, bloqueado).

## Estado actual (implementado: R1–R15)

- `parseQuery` en `src/pages/api/[col].ts` parsea `limit` (default `10`, entero `>= 0`, `Math.min(n, MAX_LIMIT)`), `page` (default `1`, entero `>= 1`), `offset` (extensión), y `pagination` (`pagination=false` → `pagination` off; si no hay `limit`, se fuerza `0`; `limit === 0` → `pagination = false`).
- `paginationMeta(totalDocs, page, limit)` en `src/pages/api/[col].ts` construye la meta completa (totalDocs, limit, totalPages, page, pagingCounter, hasPrevPage, hasNextPage, prevPage, nextPage).
- En `GET`: si `parsed.pagination` es false → `list` sin count y respuesta `{ docs }`; si no → `count` + `list` + `{ ...paginationMeta, docs }`.
- Los adaptadores respetan `limit`/`offset`: postgres `LIMIT`/`OFFSET` (`src/lib/db/postgres.ts`), mongo `cursor.limit`/`cursor.skip` (`src/lib/db/mongo.ts`).
- `count()` en postgres (`SELECT COUNT(*)`) y mongo (`countDocuments`).

## Brechas frente al contrato

| # | Brecha | Requisito | Impacto |
|---|--------|-----------|---------|
| G1 | No existe la capa Local API | R16/R17 | Bloqueado (fuera de este plan) |

## Enfoque de implementación (futuro)

### B1 — Local API (G1, bloqueado)

- `find({ collection, limit, page, pagination })` reutilizará `parseQuery` / `paginationMeta` (ya existentes).
- Fichero objetivo: `src/lib/local-api.ts` (capa a crear).

## Orden sugerido

1. R1–R15 — completado.
2. R16–R17 — cuando exista la capa Local API.

## Riesgos

- `pagination: false` + `limit=0` → devolver todos los documentos puede ser pesado en colecciones grandes; es el contrato de Payload.
- El override de `offset` sobre `page` es una extensión; documentar para no romper la meta (si se usa `offset`, la meta de `page`/`totalPages` puede no ser coherente).