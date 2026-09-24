# Tasks REST API — FlexiCMS

Checklist de ejecución. Ver `plan.md` para el enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-09-21
- **Estado: 29/36 implementadas (80%)**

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
- `src/lib/db/types.ts` (interfaz `DatabaseAdapter`)
- `src/lib/db/postgres.ts`, `src/lib/db/mongo.ts` (adaptadores)

## Fase 2 — Parámetros de consulta REST (R9–R16)

- [x] `depth` — implementado en list, find-by-id y globals. Máximo duro `8` en `src/lib/populate.ts`
- [x] `limit` — default `10`, máx `100`. Base de la paginación
- [x] `page` — default `1`. Se traduce a offset internamente
- [x] `offset` — extensión propia (no está en el doc de Payload). Si se pasa junto a `page`, prevalece `offset`
- [x] `sort` — campo único con `-campo` para descendente; multi-campo por coma/array. Default `createdAt` desc
- [x] `where` — todos los operadores (JSON y query-string Payload). Spec: `../queries/where-operators/spec.md`
- [x] `select` — proyección include/exclude con `id` forzado; en list, find-by-id y globals. Spec: `../queries/select/spec.md`
- [x] `populate` — limitación de campos y override de `defaultPopulate`. Spec: `../queries/select/spec.md`
- [ ] `locale` — no hay soporte de localización — requiere i18n
- [ ] `fallback-locale` — no hay soporte de localización — requiere i18n
- [x] `joins` — parámetro `joins` (campo tipo `join`, spec `../../specs/fields/join/spec.md`). REST delega en la Local API (misma resolución que `find`); con `overrideAccess:false` un `read` denegado del objetivo se excluye (`{docs:[],hasNextPage:false}`); shape `{docs,hasNextPage,totalDocs?}` y options por join `?joins[field][limit|sort|where|count]` + `?joins=false` (R19/R5). Verificado en `scripts/joins-test.ts` (22/22)

### Archivos relacionados

- `parseQuery` en `src/pages/api/[col].ts`
- `src/lib/select.ts` (`parseSelect`, `parsePopulate`, `knownColumns`, `resolveSelectColumns`)
- `src/lib/populate.ts` (depth / populate de relaciones)
- `src/lib/db/types.ts` (`ListOptions`)

## Fase 3 — Auth Operations (R20–R27)

Endpoints habilitados para colecciones con auth. Implementado en `specs/authentication/` (config `auth` en `Collection`, `password` + hash bcryptjs, JWT `local-jwt` con `jose`, cookies, API keys, sesiones).

- [x] POST `/api/{users}/login` — Login
- [x] POST `/api/{users}/logout` — Logout
- [x] POST `/api/{users}/unlock` — Unlock
- [x] POST `/api/{users}/refresh-token` — Refresh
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

## Fase 5 — Custom Endpoints (R30–R33) — BLOQUEADA

- [ ] `endpoints` a nivel de config — no existe
- [ ] `endpoints` en colecciones — no existe
- [ ] `endpoints` en globals — no existe
- [ ] Helpers (`addDataAndFileToRequest`, `addLocalesToRequestFromData`, `headersWithCors`) — no existen

> **Bloqueada por:** ampliar `FlexiCmsConfig`, `Collection` y `Global` con `endpoints` (`src/lib/flexi/types.ts`); router con rutas dinámicas (`:id`, `:slug`); `req.flexicms`, `req.user`, `req.locale` en el handler.

## Fase 6 — Method Override para GET (R34) — BLOQUEADA

- [ ] Cabecera `X-Payload-HTTP-Method-Override: GET` — no se procesa. Todas las peticiones POST se tratan como create

## Fase 7 — Formato de errores (R35–R36)

- [x] Todo error REST usa `{ errors: [{ message }] }`; no se usa `{ error: string }`
- [x] `403` y `404` usan los mensajes canónicos definidos en `spec.md`

## Notas de verificación

- Responde con el contrato completo en list/find-by-id/globals (verificado contra seed en postgres).
- `select`/`populate` verificados en las tres rutas de lectura (list, `[id]`, globals).