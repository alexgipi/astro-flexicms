# Plan REST API — FlexiCMS

Análisis de la implementación actual frente al contrato (`spec.md`).

- **Última actualización:** 2026-09-21
- **Estado: 29/36 implementadas (80%)**

> **Actualización:** G2 (`joins`, R19) dejó de ser brecha — el tipo de campo `join` está implementado (`../fields/join/`); REST delega en la Local API (`resolveJoins` en `src/lib/local-api/operations.ts`), con shape `{docs,hasNextPage,totalDocs?}` y options `?joins[field][limit|sort|where|count]` + `?joins=false` (verificación en `scripts/joins-test.ts`, 22/22). Pendientes: G1 (i18n), G4 (custom endpoints), G5 (method override).

> **Actualización:** los operadores geo del `where` (R14, `near`/`within`/`intersects`, `../queries/geo-operators/`) quedaron implementados — REST y Local API comparten la resolución (`resolveGeoWhere` en `src/lib/local-api/operations.ts`); postgres reescribe a `in:[ids]` y mongo usa operadores nativos. Verificación en `scripts/geo-operators-test.ts`.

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

## Brechas frente al contrato

| # | Brecha | Requisito | Prerrequisito |
|---|--------|-----------|---------------|
| G1 | `locale` / `fallback-locale` | R17/R18 | i18n / localized fields |
| G2 | ~~`joins`~~ (resuelto) | R19 | Tipo de campo `join` (`../fields/join/`; REST delega en Local API) |
| G3 | ~~Auth completo~~ (resuelto) | R20–R27 | Sistema de auth completo — ver `../authentication/spec.md` (config `auth`, `password` hash, JWT `local-jwt`, cookies/API keys, sesiones) + rutas `[col]/...` |
| G4 | Custom endpoints | R30–R33 | `endpoints` en `FlexiCmsConfig`/`Collection`/`Global`, router con `req.routeParams`, `req.flexicms`/`req.user`/`req.locale` |
| G5 | Method override | R34 | Procesar cabecera `X-Payload-HTTP-Method-Override` en POST |

R35–R36 están implementados mediante los helpers centralizados de `src/lib/api/errors.ts`, definidos y verificados junto con Access Control.

## Enfoque de implementación (futuro)

- **G1**: cuando exista i18n — filtrar documento por `locale` y resolver fallbacks.
- **G2:** resuelto (tipo `join` + Local API).
- **G3 (auth):** el sistema de auth completo está especificado en `../authentication/spec.md` (config `auth` en `Collection`, `password` con hash bcryptjs, JWT `local-jwt` con `jose`, cookies HTTP-only, API keys `useAPIKey`, sesiones `useSessions`) — ver `../authentication/`; las rutas de auth van bajo `src/pages/api/[col]/...` (R20–R27).
- **G4 (custom endpoints):** ampliar `FlexiCmsConfig`, `Collection` y `Global` con `endpoints`; router con soporte de rutas dinámicas (`:id`, `:slug`); `req.flexicms`, `req.user`, `req.locale` en el handler; helpers `addDataAndFileToRequest`, `addLocalesToRequestFromData`, `headersWithCors`.
- **G5 (method override):** en `POST` de colecciones, si la cabecera `X-Payload-HTTP-Method-Override: GET` está presente, delegar al handler GET.

## Orden sugerido

1. CRUD/Globals/params + G3 (auth) — completado.
2. G4 (custom endpoints) — después de auth (comparten `req.flexicms`/`req.user`).
3. G1 — según hoja de ruta de i18n.
4. G5 — trivial, puede ir con G4.

R35–R36 no son brechas pendientes: su implementación se mantiene en `src/lib/api/errors.ts`.

## Riesgos

- Añadir `req.user`/`req.locale` al handler afecta a todos los endpoints actuales; preparar con un contexto de petición central.
- La respuesta de globals (doc directo) difiere de colecciones; mantener el contrato de Payload.