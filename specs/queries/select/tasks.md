# Tasks Select — FlexiCMS

Checklist de ejecución. Ver `plan.md` para el enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-09-09
- **Estado: R1–R7, R9–R13 implementadas (R8, R14, R15/R16 y R17–R22 pendientes por prerrequisitos)**

## Fase 1 — `select` en REST (R1–R7)

- [x] `select` en REST (`?select[field]=true`) — parseado en `parseSelect` (`src/lib/select.ts`) y consumido en `[col].ts`
- [x] Modo include (`campo: true`) — solo se devuelven los campos marcados
- [x] Modo exclude (`campo: false`) — se devuelven todos menos los marcados
- [x] `select` vacío (`select: {}`) → solo `id` en el resultado
- [x] `id` siempre incluido aunque `select` lo excluya explícitamente
- [x] Aplica a list (`/api/{col}`), find-by-id (`/api/{col}/{id}`) y globals (`/api/globals/{slug}`)
- [x] Proyección a nivel de BD (SELECT de columnas / Mongo projection), no post-filtrado en memoria

### Archivos implicados

- `src/pages/api/[col].ts`, `src/pages/api/[col]/[id].ts`, `src/pages/api/globals/[global].ts`
- `src/lib/select.ts` (`parseSelect`, `knownColumns`, `resolveSelectColumns`)
- `src/lib/db/types.ts` (`ListOptions.select`), `src/lib/db/postgres.ts`, `src/lib/db/mongo.ts`

## Fase 2 — `select` anidado (R8) — BLOQUEADA

- [ ] `select` anidado en `group` (`?select[group][number]=true`) — requiere campo `group`
- [ ] `select` en `array` (subcampos de array) — requiere campo `array`

> **Bloqueada por:** campos `group`/`array` (docs/specs de campo pendientes de crear).

## Fase 3 — `populate` en REST (R9–R11)

- [x] `populate` en REST (`?populate[pages][text]=true`) — parseado en `parsePopulate` (`src/lib/select.ts`)
- [x] Limita los campos de los documentos relacionados poblados
- [x] Sobreescribe `defaultPopulate` de la colección relacionada

## Fase 4 — `defaultPopulate` (R12/R13)

- [x] Propiedad `defaultPopulate` en `Collection` (`src/lib/flexi/types.ts`)
- [x] Aplica al poblar relaciones sin `populate` explícito (`src/lib/populate.ts`)
- [x] `defaultPopulate` también disponible en `Global`

## Fase 5 — `defaultPopulate` + uploads (R14) — BLOQUEADA

- [ ] Al usar uploads con `defaultPopulate`, incluir `filename: true` junto a `url` (si no, devuelve `url: null`) — requiere campo `upload`

> **Bloqueada por:** campo `upload` (doc/spec de campo pendiente de crear).

## Fase 6 — `forceSelect` (R15/R16) — BLOQUEADA

- [ ] Propiedad `forceSelect` en `Collection` (`src/lib/flexi/types.ts`) — campos siempre incluidos en la proyección aunque `select` los excluya
- [ ] Aplica a list, find-by-id y globals (REST y Local API)

> **Bloqueada por:** capa de hooks (`beforeRead`/`afterRead`) no implementada.

## Fase 7 — Local API (R17–R22) — BLOQUEADA

- [ ] `select` en `find({ collection, select })` — reutilizando la lógica de `parseQuery` / proyección de BD
- [ ] `select` en `findByID({ collection, id, select })` y globals
- [ ] Modo include / exclude (mismo contrato que REST) y `id` siempre incluido
- [ ] `select` vacío (`select: {}`) → solo `id` en el resultado
- [ ] `populate` en `find({ collection, populate })` — override de `defaultPopulate` por consulta
- [ ] La config `defaultPopulate` de la colección relacionada aplica igualmente al poblar desde Local API

> **Bloqueada por:** no existe la capa de Local API. Se desbloqueará al crearla.

## Notas de verificación

- `GET /api/posts?select[title]=true&select[rating]=true` → solo `id`, `title`, `rating`.
- `GET /api/posts?select[body]=false` → todos menos `body`.
- `GET /api/posts?populate[users][name]=true` → relación poblada solo con `id`+`name`.
- La advertencia de `filename` (R14) aplica cuando el campo `upload` exista.