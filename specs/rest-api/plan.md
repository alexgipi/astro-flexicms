# Plan REST API — FlexiCMS

Análisis de la implementación actual frente al contrato (`spec.md`).

- **Última actualización:** 2026-12-26
- **Estado:** ✅ 37/38 del contrato REST previo (R17/R18 cerrados el 2026-11-27 por `../configuration/localization/` F3); R40–R46 (Versions/Drafts/Autosave) implementados como adaptadores de Local API y verificados por HTTP E2E (2026-12-26, `test/rest-api/versions-rest.int.spec.ts`).

> **Corrección (2026-12-13):** el middleware rechazaba todo `/api/<segmento>` que no fuera colección con `Unknown collection`, de modo que las rutas inyectadas `/api/globals/{slug}`, `/api/flexicms/health` y `/api/flexicms-jobs/*` nunca alcanzaban su handler. Ahora `RESERVED_API_PREFIXES` (`admin`, `globals`, `flexicms`, `flexicms-jobs`) las excluye del gate. Evidencia: `test/astro/ssr/globals-api-middleware.spec.ts` y verificación HTTP en `templates/basic` (`GET /api/globals/site_settings` → doc singleton; `/api/flexicms/health` → `{ok:true}`).

> **Actualización:** G5 (method override, R34) dejó de ser brecha — `src/lib/api/method-override.ts` (`wantsGetOverride`, `overrideSearchParams`, `overrideJsonOptions`) y la delegación en los handlers `GET` de `src/pages/api/[col].ts`, `src/pages/api/[col]/[id].ts` y `src/pages/api/globals/[global].ts`, con la cabecera propia `X-Flexicms-HTTP-Method-Override: GET` (no se acepta la de Payload; ver desviaciones en `spec.md`). Verificación en `test/rest-api/method-override.int.spec.ts` (`pnpm test:method-override`, 15/15). G6 (Versions/Drafts/Autosave) también quedó implementado y su HTTP E2E cerrado el 2026-12-26 (`test/rest-api/versions-rest.int.spec.ts`).

> **Actualización:** G4 (custom endpoints, R30–R33) dejó de ser brecha — `endpoints` en `FlexiCmsConfig`/`Collection`/`Global` (`src/lib/flexi/types.ts`), matcher de rutas dinámicas con `req.routeParams` y helpers R33 en `src/lib/api/custom-endpoints.ts`, despachados desde las rutas REST y `src/pages/api/[...custom].ts`. Verificación en `test/rest-api/endpoints-test.int.spec.ts` (`pnpm test:endpoints`). G1 y G5 están resueltos y el HTTP E2E de Versions está cerrado (2026-12-26).

> **Actualización:** G2 (`joins`, R19) dejó de ser brecha — el tipo de campo `join` está implementado (`../fields/join/`); REST delega en la Local API (`resolveJoins` en `src/lib/local-api/operations.ts`), con shape `{docs,hasNextPage,totalDocs?}` y options `?joins[field][limit|sort|where|count]` + `?joins=false` (verificación en `test/fields/joins-test.int.spec.ts`, 22/22). G1, G4 y G5 están resueltos (ver estado); hoy solo falta el HTTP E2E de Versions.

> **Actualización:** los operadores geo del `where` (R14, `near`/`within`/`intersects`, `../queries/geo-operators/`) quedaron implementados — REST y Local API comparten la resolución (`resolveGeoWhere` en `src/lib/local-api/operations.ts`); postgres reescribe a `in:[ids]` y mongo usa operadores nativos. Verificación en `test/fields/geo-operators-test.int.spec.ts`.

> **Actualización:** G3 (auth, R20–R27) dejó de ser una brecha — implementado en `../authentication/` (config `auth` en `Collection`, `password` + hash bcryptjs, JWT `local-jwt` con `jose`, cookies HTTP-only, API keys, sesiones) con las rutas bajo `src/pages/api/[col]/...`.

> **Reconciliación:** el documento anterior marcaba 16/34. `select` y `populate` están implementados (parseados en `src/lib/select.ts` y aplicados en list, find-by-id y globals), así que suben a 18/34.

## Estado actual (implementado)

### 1. CRUD y Globals

- `src/pages/api/[col].ts`: GET (find), POST (create), PATCH (update all por `where`), DELETE (delete all por `where`), más helpers `parseQuery`, `paginationMeta`, `buildRecord`/`buildPatch` (`src/lib/casting.ts`), validación de relaciones (`findInvalidRelations` en `src/lib/collections.ts`).
- `src/pages/api/[col]/count.ts`: GET count → `{ totalDocs }`.
- `src/pages/api/[col]/[id].ts`: GET/PATCH/DELETE por ID.
- `src/pages/api/globals/[global].ts`: GET/POST globals (doc directo; POST hace upsert).

### 2. Parámetros de consulta

- `depth`: `parseQuery` en `[col].ts`, `[id].ts:28` y `globals/[global].ts:28` (default `flexicmsConfig.defaultDepth ?? 2`; tope `HARD_MAX_DEPTH = 8` en `src/lib/populate.ts`).
- `limit`/`page`/`offset`/`pagination`: `parseQuery` + `paginationMeta` en `[col].ts`.
- `sort`: `parseQuery` en `[col].ts` (campo único con `-`; multi-campo coma/array) — ver `sort/spec.md`.
- `where`: `parseWhere` en `src/lib/parse-where.ts` + `resolveNestedWhere` en `src/lib/nested-where.ts` — ver `where-operators/spec.md`.
- `select`/`populate`: `parseSelect`/`parsePopulate`/`knownColumns`/`resolveSelectColumns` en `src/lib/select.ts`, aplicados en `[col].ts`, `[id].ts` y `globals/[global].ts` — ver `select/spec.md`.

### 3. Custom endpoints

- `src/lib/api/custom-endpoints.ts`: `matchCustomPath` (rutas dinámicas `:name` → `routeParams`), `runEndpoint` (`req.flexicms`/`config`/`user`/`routeParams`), `tryDispatchCustom` (orden global → colección → config) y los helpers `addDataAndFileToRequest`, `addLocalesToRequestFromData`, `headersWithCors`.
- Despacho desde `[col].ts`, `[col]/[id].ts`, `globals/[global].ts` y `src/pages/api/[...custom].ts` (rutas de 3+ segmentos); si no coincide ningún endpoint, la ruta built-in sigue su curso.

## Brechas frente al contrato

| # | Brecha | Requisito | Prerrequisito |
|---|--------|-----------|---------------|
| G1 | ~~`locale` / `fallback-locale`~~ (resuelto) | R17/R18 | ✔ `../configuration/localization/` F3 (2026-11-27); evidencia `test/rest-api/localization-rest.int.spec.ts` |
| G2 | ~~`joins`~~ (resuelto) | R19 | Tipo de campo `join` (`../fields/join/`; REST delega en Local API) |
| G3 | ~~Auth completo~~ (resuelto) | R20–R27 | Sistema de auth completo — ver `../authentication/spec.md` (config `auth`, `password` hash, JWT `local-jwt`, cookies/API keys, sesiones) + rutas `[col]/...` |
| G4 | ~~Custom endpoints~~ (resuelto) | R30–R33 | `endpoints` en `FlexiCmsConfig`/`Collection`/`Global`, `req.routeParams`, `req.flexicms`/`req.user` + helpers R33 |
| G5 | ~~Method override~~ (resuelto) | R34 | `src/lib/api/method-override.ts` + `X-Flexicms-HTTP-Method-Override` en `[col]`, `[col]/[id]` y `globals/[global]`; verificación en `pnpm test:method-override` |
| G6 | No hay query params `draft`/`autosave`, rutas de versiones ni `readVersions` | R40–R46 | Pendiente; contrato común en `../versions/spec.md`, implementación delegada en Local API |

R35–R36 están implementados mediante los helpers centralizados de `src/lib/api/errors.ts`, definidos y verificados junto con Access Control.

## Enfoque de implementación (futuro)

- **G1**: resuelto — `localeParamsFromSearchParams` en `packages/core/src/localization/rest.ts`, aplicado en colecciones, globals y versions (incluido `duplicate` y el method override); `?locale=`/`?fallback-locale=` con 400 sin `localization`.
- **G2:** resuelto (tipo `join` + Local API).
- **G3 (auth):** el sistema de auth completo está especificado en `../authentication/spec.md` (config `auth` en `Collection`, `password` con hash bcryptjs, JWT `local-jwt` con `jose`, cookies HTTP-only, API keys `useAPIKey`, sesiones `useSessions`) — ver `../authentication/`; las rutas de auth van bajo `src/pages/api/[col]/...` (R20–R27).
- **G4 (custom endpoints):** resuelto — `endpoints` en config/colecciones/globals, rutas dinámicas (`:name`) con `req.routeParams`, `req.flexicms`/`req.config`/`req.user` en el handler y helpers `addDataAndFileToRequest`, `addLocalesToRequestFromData`, `headersWithCors` (`src/lib/api/custom-endpoints.ts`).
- **G5 (method override):** resuelto — `src/lib/api/method-override.ts` + delegación en los handlers `GET` de `[col].ts`, `[col]/[id].ts` y `globals/[global].ts`. Body form-urlencoded como query string; JSON solo en findByID (bajo `data`); sin cabecera, create/update se mantienen y `POST /api/{col}/{id}` responde 405.

## Orden sugerido

1. CRUD/Globals/params + G3 (auth) + G4 (custom endpoints) + G5 (method override) — completado.
2. G1 (`locale`/`fallback-locale`) — ✅ resuelto por `../configuration/localization/` F3 (2026-11-27).
3. G6 (Versions/Drafts/Autosave) — tras implementar las operaciones correspondientes de Local API (`../local-api/` y `../versions/`).

R35–R36 no son brechas pendientes: su implementación se mantiene en `src/lib/api/errors.ts`.

## Riesgos

- `req.user` en el handler de custom endpoints lo deja el middleware (null si guest): el endpoint no autentica por sí mismo y `req.locale` queda sin valor cuando el body no trae datos de locale (`addLocalesToRequestFromData` rellena desde `req.data`; el locale de contenido se resuelve en `../configuration/localization/`).
- La respuesta de globals (doc directo) difiere de colecciones; mantener el contrato de Payload.
