# Tasks REST API — FlexiCMS

Checklist de ejecución. Ver `plan.md` para el enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-12-30
- **Estado:** ✅ 37/38 del contrato REST previo (R17/R18 cerrados el 2026-11-27 por `../configuration/localization/` F3); R40-R46 (Versions/Drafts/Autosave) implementados como adaptadores de Local API y verificados por HTTP E2E (2026-12-26, `test/rest-api/versions-rest.int.spec.ts`). R20/R23 ampliados con refresh tokens (2026-12-30, `../authentication/refresh-tokens/`, evidencia `test/core/unit/refresh-tokens.unit.spec.ts`).

## Corrección de middleware (2026-12-13)

- [x] `RESERVED_API_PREFIXES` excluye `globals`, `flexicms` y `flexicms-jobs` del gate de `Unknown collection` (`packages/astro/src/middleware.ts`) — evidencia `test/astro/ssr/globals-api-middleware.spec.ts` + HTTP live en `templates/basic`.

> Recuento del contrato previo: R17 (`locale`) y R18 (`fallback-locale`) están implementados vía `../configuration/localization/` F3 (evidencia `test/rest-api/localization-rest.int.spec.ts`). R40–R46 implementados y con cobertura HTTP E2E cerrada el 2026-12-26 (`test/rest-api/versions-rest.int.spec.ts`).

## Fase 1 — CRUD de colecciones (R1–R8)

- [x] GET `/api/{col}` — Find (lista paginada) — responde `{ docs, totalDocs, limit, totalPages, page, pagingCounter, hasPrevPage, hasNextPage, prevPage, nextPage }`
- [x] POST `/api/{col}` — Create — responde `{ message, doc }` (201)
- [x] PATCH `/api/{col}` — Update all (por `where`) — responde `{ docs, errors }`
- [x] DELETE `/api/{col}` — Delete all (por `where`) — responde `{ docs, errors }`
- [x] GET `/api/{col}/count` — Count — responde `{ totalDocs }` (`src/pages/api/[col]/count.ts`)
- [x] GET `/api/{col}/{id}` — Find By ID
- [x] PATCH `/api/{col}/{id}` — Update By ID — responde `{ message: 'Updated successfully.', doc }`
- [x] DELETE `/api/{col}/{id}` — Delete By ID — responde con el doc eliminado (200)

### Archivos relacionados

- `src/pages/api/[col].ts`
- `src/pages/api/[col]/[id].ts`
- `src/pages/api/[col]/count.ts`
- `packages/db/src/types.ts` (interfaz `DatabaseAdapter`)
- `packages/db/src/postgres.ts`, `packages/db/src/mongo.ts` (adaptadores)

## Fase 2 — Parámetros de consulta REST (R9–R16)

- [x] `depth` — implementado en list, find-by-id y globals. Máximo duro `8` en `src/lib/populate.ts`
- [x] `limit` — default `10`, máx `100`. Base de la paginación
- [x] `page` — default `1`. Se traduce a offset internamente
- [x] `offset` — extensión propia (no está en el doc de Payload). Si se pasa junto a `page`, prevalece `offset`
- [x] `sort` — campo único con `-campo` para descendente; multi-campo por coma/array. Default `createdAt` desc
- [x] `where` — todos los operadores (JSON y query-string Payload). Spec: `../queries/where-operators/spec.md`
- [x] `select` — proyección include/exclude con `id` forzado; en list, find-by-id y globals. Spec: `../queries/select/spec.md`
- [x] `populate` — limitación de campos y override de `defaultPopulate`. Spec: `../queries/select/spec.md`
- [x] `locale` — implementado el 2026-11-27 por `../configuration/localization/` F3 (R17): `?locale=` en colecciones, globals y versions; evidencia `test/rest-api/localization-rest.int.spec.ts`.
- [x] `fallback-locale` — implementado en la misma spec (R18): `?fallback-locale=` con tokens `null`/`false`/`none`; misma evidencia.
- [x] `joins` — parámetro `joins` (campo tipo `join`, spec `../../specs/fields/join/spec.md`). REST delega en la Local API (misma resolución que `find`); con `overrideAccess:false` un `read` denegado del objetivo se excluye (`{docs:[],hasNextPage:false}`); shape `{docs,hasNextPage,totalDocs?}` y options por join `?joins[field][limit|sort|where|count]` + `?joins=false` (R19/R5). Verificado en `test/fields/joins-test.int.spec.ts` (22/22)

### Archivos relacionados

- `parseQuery` en `src/pages/api/[col].ts`
- `src/lib/select.ts` (`parseSelect`, `parsePopulate`, `knownColumns`, `resolveSelectColumns`)
- `src/lib/populate.ts` (depth / populate de relaciones)
- `packages/db/src/types.ts` (`ListOptions`)

## Fase 3 — Auth Operations (R20–R27)

Endpoints habilitados para colecciones con auth. Implementado en `specs/authentication/` (config `auth` en `Collection`, `password` + hash bcryptjs, JWT `local-jwt` con `jose`, cookies, API keys, sesiones).

- [x] POST `/api/{users}/login` — Login
- [x] POST `/api/{users}/logout` — Logout
- [x] POST `/api/{users}/unlock` — Unlock
- [x] POST `/api/{users}/refresh-token` - Refresh (body `{ refreshToken }` y `refreshToken` en login/refresh: `../authentication/refresh-tokens/`, 2026-12-30; evidencia `test/core/unit/refresh-tokens.unit.spec.ts`)
- [x] POST `/api/{users}/verify/{token}` — Verify User
- [x] GET `/api/{users}/me` — Current User
- [x] POST `/api/{users}/forgot-password` — Forgot Password
- [x] POST `/api/{users}/reset-password` — Reset Password

> Implementadas las 8 rutas bajo `src/pages/api/[col]/...` + operaciones en `src/lib/auth/operations.ts`; 404 en colecciones sin `auth`.

## Fase 4 — Globals (R28/R29)

- [x] GET `/api/globals/{slug}` — Get Global
- [x] POST `/api/globals/{slug}` — Update Global (Payload usa `POST`)

### Archivos relacionados

- `src/pages/api/globals/[global].ts`

## Fase 5 — Custom Endpoints (R30–R33)

- [x] `endpoints` a nivel de config — `config.endpoints` (`src/lib/flexi/types.ts`), despachado sobre los segmentos tras `/api`
- [x] `endpoints` en colecciones — `collection.endpoints`, despachado sobre los segmentos tras `/api/{slug}`; el despacho corre **antes** del check de colección en `[col].ts` y `[col]/[id].ts` para permitir paths de config con 2+ segmentos
- [x] `endpoints` en globals — `global.endpoints`, despachado sobre los segmentos tras `/api/globals/{slug}`
- [x] Router con rutas dinámicas: `path` con segmentos `:name` → `req.routeParams` (`matchCustomPath`); el primer endpoint que coincide por `method` y shape gana
- [x] `req.flexicms`, `req.config` y `req.user` en el handler (`runEndpoint`); los endpoints **no** autentican por sí mismos
- [x] Rutas con 3+ segmentos vía `src/pages/api/[...custom].ts` (p. ej. `/api/globals/{slug}/...`)
- [x] Helpers exportados en `src/lib/flexi/index.ts`: `addDataAndFileToRequest` (JSON y `multipart/form-data` → `req.file`), `addLocalesToRequestFromData` (`req.locale`/`req.fallbackLocale` desde `req.data`; sin datos de locale quedan sin valor), `headersWithCors` (según `config.cors`)
- [x] Validación de `endpoints` en config (`src/lib/flexi/config-helpers.ts`)

### Archivos relacionados

- `src/lib/api/custom-endpoints.ts`
- `src/pages/api/[...custom].ts`, `src/pages/api/[col].ts`, `src/pages/api/[col]/[id].ts`, `src/pages/api/globals/[global].ts`
- `test/rest-api/endpoints-test.int.spec.ts` (`pnpm test:endpoints`)

## Fase 6 — Method Override para GET (R34) ✔

- [x] `src/lib/api/method-override.ts`: `METHOD_OVERRIDE_HEADER` (`X-Flexicms-HTTP-Method-Override`), `wantsGetOverride`, `overrideSearchParams` (form-urlencoded → query string) y `overrideJsonOptions` (JSON bajo `data`).
- [x] `POST /api/{col}`: con la cabecera delega en el `GET`Handler (find); JSON → 400.
- [x] `POST /api/{col}/{id}`: nuevo handler que solo existe para el override (findByID), con soporte JSON bajo `data`; sin cabecera → 405.
- [x] `POST /api/globals/{global}`: con la cabecera delega en el `GET` (findGlobal); JSON → 400. Sin la cabecera mantiene el upsert.
- [x] El `req` propagado a hooks/access es un `GET` sintético sin `content-type`/`content-length`, de modo que el pipeline es el mismo que en un `GET` real.
- [x] Verificación: `test/rest-api/method-override.int.spec.ts` (`pnpm test:method-override`, 15/15), incluido en `pnpm test:http`.

## Fase 7 — Formato de errores (R35–R36)

- [x] Todo error REST usa `{ errors: [{ message }] }`; no se usa `{ error: string }`
- [x] `403` y `404` usan los mensajes canónicos definidos en `spec.md`

## Fase 8 — Versions, Drafts y Autosave (R40–R46)

- [x] `draft` booleano en create/update/read de colecciones y globals, traducido a Local API y conforme a `../versions/spec.md`.
- [x] `autosave` booleano en los endpoints REST de update, delegado a Local API.
- [x] GET list/by-ID y POST restore de versiones para colecciones y globals.
- [x] Query options/paginación y envelopes de respuesta definidos en `spec.md`.
- [x] `readVersions` para lectura; restore comprueba también update access.
- [x] Errores/config no habilitada y query parsing requieren pruebas HTTP E2E específicas (errores usan handlers canónicos R35–R36). *Evidencia 2026-12-26: `test/rest-api/versions-rest.int.spec.ts` cubre limit/page/depth/trash inválidos (400), colección/global desconocidos (404), sin Versions (400), `readVersions`/restore denegados (403), autosave revision inválida (400) y `drafts.validate` explícito (400) vs autosave (200).*
- [x] Suite de parity REST↔Local API para draft/version/autosave requiere test HTTP específico. *Evidencia 2026-12-26: `test/rest-api/versions-rest.int.spec.ts` compara listado de versiones y draft/autosave/restore contra `flexicms.findVersions`/`findGlobalVersions` y handlers REST reales (4 tests en verde).*

## Notas de verificación

- Responde con el contrato completo en list/find-by-id/globals (verificado contra seed en postgres).
- `select`/`populate` verificados en las tres rutas de lectura (list, `[id]`, globals).
