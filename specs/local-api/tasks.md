# Tasks Local API — FlexiCMS

Checklist de ejecución. Ver `plan.md` para el enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-12-30
- **Estado:** ✅ Implementada y verificada (2026-12-26): CRUD, `joins`, uploads, `duplicate`/`duplicateFromID`, `findDistinct`, Versions/Drafts/Autosave, `locale`/`fallbackLocale` (L12), `overrideLock` (L13), `permissions` en `auth` (L23), `refreshToken` en `login` + `redeemRefreshToken` (L24/L42, 2026-12-30), generación de tipos (L36) y parity HTTP de Versions verificada.

## Corrección de `where` en lecturas draft (2026-12-15)

- [x] `findOperation` evalúa el `where` sobre el snapshot de versión (no sobre la fila base) cuando `draft: true`: un slug cambiado en borrador resuelve en `/<slug>?draft=true` sin publicar. Evidencia: `test/core/integration/draft-slug-query.int.spec.ts`.

## Corrección de globals (2026-12-13, L29)

- [x] Identidad Payload: `globalSchemaFields` declara `globalType` (slug) y deja el `id` al adapter — `test/core/unit/global-schema-identity.unit.spec.ts`.
- [x] `findGlobal`/`updateGlobal` localizan el singleton por `globalType`; bootstrap con `defaultValue` (R6.2) y `globalType` en tipos generados.
- [x] Migración con datos de tablas legacy (`id = slug`): `normalizeGlobalTable` (PG) + reinserción conservando campos — `test/local-api/globals-uuid-postgres.int.spec.ts` (live) y `GET /api/globals/site_settings` en `templates/basic`.

## Fase 1 — Instancia `flexicms` y `getFlexicms()` (L1–L3)

- [x] Crear el tipo `FlexiCms` (instancia con métodos `find`, `findByID`, `count`, `create`, `update`, `delete`, `findGlobal`, `updateGlobal`, `auth`, `login`, `forgotPassword`, `resetPassword`, `unlock`, `verifyEmail`, `sendEmail`) — sustituye `FlexiCmsRef` en `src/lib/flexi/context.ts`.
- [x] `getFlexicms(options?: { config?: FlexiCmsConfig })` en `src/lib/flexi/index.ts`: singleton por proceso; sin `config` carga `flexicms.config.ts` del proyecto; inicializa DB adapter y `ensureSchema` una sola vez.
- [x] La instancia expone `config` (acceso a colecciones/globals).
- [x] `flexicms.sendEmail` delegando en `src/lib/auth/email.ts` (adapter configurado).

### Archivos relacionados

- `src/lib/flexi/index.ts` (export `getFlexicms` + tipo `FlexiCms` vía `types.ts`)
- `src/lib/flexi/context.ts` (`FlexiCmsRef` → sustituir / re-tipar)
- `flexicms.config.ts` (config de referencia para el singleton)

## Fase 2 — Read ops (L15–L17, L29)

- [x] `find` — extraer el cuerpo de `src/pages/api/[col].ts` (GET) a la capa local: `where`/`sort`/`limit`/`page`/`depth`/`select`/`populate`/`pagination`+`paginationMeta`, reutilizando `parseWhere`, `resolveNestedWhere`, `parseSelect`/`resolveSelectColumns`, `knownColumns`, `buildAccessRequest`+`resolveAccess`, hooks de colección y después campo.
- [x] `findByID` — extraer `src/pages/api/[col]/[id].ts` (GET) + `populate` + field hooks afterRead.
- [x] `count` — extraer `src/pages/api/[col]/count.ts` (GET): `{ totalDocs }` sobre `where`.
- [x] `findGlobal` — extraer `src/pages/api/globals/[global].ts` (GET) con upsert de defaults si no existe.
- [x] Aceptan `overrideAccess`/`user`/`context`/`showHiddenFields`/`depth`/`select`/`populate`.

### Archivos relacionados

- `src/pages/api/[col].ts`, `src/pages/api/[col]/[id].ts`, `src/pages/api/[col]/count.ts`, `src/pages/api/globals/[global].ts`
- `src/lib/select.ts`, `src/lib/populate.ts`, `src/lib/parse-where.ts`, `src/lib/nested-where.ts`, `src/lib/pagination.ts`
- `src/lib/access/index.ts` / `resolve-access.ts`, `src/lib/hooks/collections.ts`, `src/lib/hooks/fields.ts`

## Fase 3 — Write ops (L14, L19–L22, L30)

- [x] `create` — extraer el POST de `[col].ts`: defaults, slug autogenerado, auth fields (`prepareAuthWriteData`), validación, casting (`buildRecord`), access, hooks beforeValidate/beforeChange/afterChange, `disableVerificationEmail`.
- [x] `update` por ID — extraer PATCH de `[id].ts` (`buildPatch`).
- [x] `update` por `where` — extraer PATCH de `[col].ts` → `{ docs, errors }`.
- [x] `delete` por ID — extraer DELETE de `[id].ts`.
- [x] `delete` por `where` — extraer DELETE de `[col].ts` → `{ docs, errors }`.
- [x] `updateGlobal` — extraer POST de `globals/[global].ts`.

### Archivos relacionados

- `src/lib/casting.ts`, `src/lib/validation.ts`, `src/lib/slug.ts`, `src/lib/collections.ts`, `src/lib/search.ts`
- `src/lib/auth/fields.ts`, `src/lib/access/fields.ts`

## Fase 4 — Auth ops (L23–L28)

- [x] Refactorizar `src/lib/auth/operations.ts`: separar "devolver datos" de "escribir cookies/estrategia". Las ops locales devuelven `{ token, user, exp }`/datos; las rutas HTTP conservan cookies/sesión.
- [x] `login`, `forgotPassword` (token), `resetPassword` (`{ token, user }`), `unlock`, `verifyEmail`, `auth` (desde `headers` → `{ user, responseHeaders }`). `login` añade `refreshToken?` y `redeemRefreshToken` (L42, 2026-12-30, `../authentication/refresh-tokens/`).
- [x] Mantener la ejecución de auth hooks (`beforeLogin`/`afterLogin`/`afterLogout`/`afterRefresh`/`afterMe`/`afterForgotPassword` y reemplazo `refresh`/`me`).

### Archivos relacionados

- `src/lib/auth/operations.ts`, `src/lib/auth/jwt.ts`, `src/lib/auth/password.ts`, `src/lib/auth/strategies.ts`, `src/lib/auth/sessions.ts`, `src/lib/auth/cookies.ts`

## Fase 5 — `req.flexicms` en hooks y access (L2, L4)

- [x] `buildAccessRequest` (`src/lib/access/resolve-access.ts`) recibe la instancia y la inyecta (`req.flexicms`) en lugar de `{ config }`.
- [x] `buildHookRequest` (`src/lib/hooks/context.ts`) idem.
- [x] Threading de `req` opcional en todas las operaciones: si llega `req`, se propaga a acceso/hooks; si no, contexto sintético (verificar que hooks no rompen sin `req` HTTP).

## Fase 6 — Refactor de REST para delegar (L31–L33)

- [x] `[col].ts` (GET/POST/PATCH/DELETE) delegan en `flexicms.find/create/update/delete`.
- [x] `[id].ts` (GET/PATCH/DELETE) delegan en `findByID/update/delete`.
- [x] `[col]/count.ts` delega en `count`.
- [x] `globals/[global].ts` (GET/POST) delega en `findGlobal/updateGlobal`.
- [x] Las rutas de auth usan las ops locales y solo añaden cookies/versión HTTP de la respuesta.
- [x] Errores: la capa HTTP mantiene la envoltura `{ errors: [{ message }] }` y los mensajes canónicos (`src/lib/api/errors.ts`).
- [x] `pnpm typecheck` y suite REST existente siguen verdes.

## Fase 7 — Opciones transversales (L5–L11)

- [x] `overrideAccess` (default `true`) + `user` en todas las operaciones.
- [x] `context` — se propaga como `args.context`/`req.context` (misma referencia).
- [x] `showHiddenFields` (usa `stripHiddenFields`/`hiddenFieldNames` de `src/lib/auth/fields.ts`).
- [x] `pagination: false` en `find`.
- [x] `disableErrors` → `findByID`: `null`; `find`: `[]`.
- [x] `disableTransaction` (adapter `transaction?`; default con transacción donde soportado).

## Fase 8 — Tests y verificación (L31–L36)

- [x] `test/local-api/local-api-test.int.spec.ts`: unit de `getFlexicms` singleton + cada op contra DB de test (57/57 verdes).
- [x] Parity: misma seed + misma query vía Local API y vía HTTP (REST) → mismo contrato de datos.
- [x] Auth hooks siguen ejecutándose correctamente al invocar `login`/`auth`/etc. vía Local API.
- [x] `pnpm typecheck` + build + suites de REST y hooks verdes.

## Fase 10 — Uploads (L14.1/L19.1) ✔

- [x] `file` / `filePath` en create y update (`src/lib/local-api/types.ts`, `normalizeOperationUpload` en `src/lib/local-api/operations.ts`)
- [x] Parity REST ↔ Local API en create/replace/update; REST multipart rechaza `filePath`
- [x] `removeUploadFile` quita binario y metadatos sin eliminar el documento
- [x] Verificación: `pnpm test:uploads`, `pnpm test:uploads:http`, `pnpm test:upload-field*`

## Fase 11 — `duplicate` local (L14/L14.3/L14.4) ✔

- [x] `DuplicateOptions` en `src/lib/local-api/types.ts`, registrada en `OperationArgs` y `FlexiCms`, con `duplicateFromID` en `CreateOptions`.
- [x] `duplicateOperation` en `src/lib/local-api/operations.ts`: acceso `read` sobre el origen (con `where` restringido) y `create` sobre el resultante, sin operación de access nueva; no copia `id`/`createdAt`/`updatedAt`.
- [x] Sufijo ` (Duplicated)` con reintentos ` (Duplicated N)` hasta 10 → 409, sobre `slug`/`unique` y `admin.useAsTitle`, saltándose los campos con su propio hook `beforeDuplicate`; el slug se genera con `defaultSlugify` (`src/lib/slugify.ts`), sin duplicar la lógica local de la ruta REST.
- [x] Hooks de colección y de campo con `operation: 'duplicate'`, incluido `beforeDuplicate` por campo y `afterChange` con `previousDoc` = origen.
- [x] `create` con `duplicateFromID` (L14.3): parte del documento origen y aplica `data` encima; 404 si el origen no existe.
- [x] `POST /api/{col}/{id}/duplicate` reducido a delegar en `flexicms.duplicate` conservando `201 { message, doc }` y los códigos de error; errores vía `handleLocalError`.
- [x] Respuesta con `showHiddenFields`/`stripFieldAccess` (L8): la copia ya no expone campos ocultos (p. ej. el hash de `password` al duplicar un usuario).
- [x] Verificación: `pnpm typecheck`; `test/local-api/local-api-test.int.spec.ts` 122/122 (14 asserts nuevos de `duplicate`/`duplicateFromID`); `pnpm test:access:http` 60/60 (incluye `POST /api/posts/{id}/duplicate` con token y invitado); `pnpm test:field-hooks` 29/29; `pnpm test` verde.

## Fase 12 — `findDistinct` (L18) ✔

- [x] Capacidad opcional `distinct?(name, field, options)` en `DatabaseAdapter` (`packages/db/src/types.ts`) con `DistinctOptions`/`DistinctResult`.
- [x] Postgres: `SELECT DISTINCT` + `COUNT(DISTINCT)` reutilizando `buildGroup`, con `IS NOT NULL`, `ORDER BY` por la propia columna (ASC por defecto) y `LIMIT`/`OFFSET`.
- [x] Mongo: `distinct` nativo + orden/paginación en memoria con `compareDistinct`, replicando el `ORDER BY`/nulos de postgres.
- [x] `findDistinctOperation` con el mismo access control de lectura que `find`: `where` + access de colección, field access del campo (403 si no es legible), `field` inexistente 400, y error 500 explícito si el adaptador no expone `distinct`.
- [x] `sort` acepta `SortKey[]` y string (parity Payload); `perPage` como alias de `limit`; `disableErrors` devuelve el resultado vacío.
- [ ] Cobertura específica del 403 por field access en `findDistinct`: el antiguo caso usaba `internal_notes.code`, fixture retirado de la configuración activa.
- [x] Verificación de implementación: `pnpm typecheck`; el test de field access indicado arriba ya no forma parte de `test/local-api/local-api-test.int.spec.ts`.

## Pendientes (no bloquean)

- [x] L12 `locale`/`fallbackLocale` — implementado el 2026-11-27 por `../../configuration/localization/` F1–F3 (resolución única en `packages/core/src/localization/resolve.ts`, opciones en `packages/core/src/local-api/types.ts`); evidencia: `test/core/integration/localization-persistence.int.spec.ts`.
- [x] L13 `overrideLock` — cerrado el 2026-12-12 con `../admin/locked-documents/` (`test/core/integration/locked-documents.int.spec.ts`).
- [x] L23 `permissions` en `auth` (2026-12-16) - shape fijado: `{ canAccessAdmin, collections, globals }` con entradas `{ permission, where? }` vía `computePermissions`/`resolveAccess`; `AuthResult.permissions`, `GET /api/{col}/me` y `POST /api/access`. Evidencia: `test/core/unit/auth-permissions.unit.spec.ts`, `test/core/integration/auth-permissions.int.spec.ts`, `test/astro/integration/access-operation.int.spec.ts` (`pnpm test:permissions` 14/14).
- [x] L24/L42 `refreshToken` en `login` y `redeemRefreshToken` (2026-12-30, `../authentication/refresh-tokens/`): `LoginResult.refreshToken?`, `flexicms.redeemRefreshToken({ collection, refreshToken })` → `{ collection, user, token, exp, refreshToken } | null`, sin cookies/hooks y sin `removeTokenFromResponses`. Evidencia: `test/core/unit/refresh-tokens.unit.spec.ts`.
- [x] L36 generación de tipos por documento — cerrado el 2026-12-12 por `../../typescript/generating-types/` (`flexicms generate:types` + `GeneratedTypes` en la Local API); evidencia `test/typescript/typed-local-api.check.ts` y `test/typescript/generate-types.unit.spec.ts`.

## Fase 13 — `permissions` en `auth` (L23, 2026-12-16)

- [x] `computePermissions` (`packages/core/src/access/permissions.ts`) evalúa cada access fn con `id`/`data`/`doc`/`siblingData` indefinidos, reutilizando `resolveAccess`; `Where` se refleja como `{ permission: true, where }`.
- [x] `canAccessAdmin` desde el access `admin` de la colección auth; `admin`/`unlock`/`readVersions` incluidos cuando aplica; colecciones/globals internos excluidos.
- [x] `AuthResult.permissions` (mapa con sesión, `null` sin sesión) y `GET /api/{col}/me` con el mismo mapa (`meOperation`).
- [x] Endpoint `POST /api/access` (y `GET`, parity doc): `packages/astro/src/pages/api/access.ts`, `accessOperation`, ruta inyectada y `access` añadido a `RESERVED_API_PREFIXES`.
- [x] Tests: `test/core/unit/auth-permissions.unit.spec.ts`, `test/core/integration/auth-permissions.int.spec.ts`, `test/astro/integration/access-operation.int.spec.ts`; `pnpm test:permissions` 14/14, `pnpm test` 763 passed, typechecks `@flexicms/core`/`@flexicms/astro`.
- [ ] Seguimiento (fuera de esta fase): reflejo de field access en el mapa y consumo client-side del mapa en el Admin.

## Fase 13 — Versions, Drafts y Autosave (L37–L41)

- [x] Propagar `draft` a create/update/find/findByID y globals según `../versions/spec.md` (primer create, `_status`, read/write draft y publicación explícita).
- [x] Propagar `autosave` a update por ID/where y `updateGlobal`; reusar una única versión marcada `autosave`.
- [x] Añadir métodos collection/global `find*Versions`, `find*VersionByID` y `restore*Version`.
- [x] Tipar versiones completas con snapshot, ID string, metadata y `parent` solo para colección; resultado paginado y opciones comunes.
- [x] Aplicar `readVersions` con `overrideAccess:false`; restore también requiere update access.
- [x] Verificar REST HTTP de Versions y los escenarios de transacción/concurrency; paginación, depth, hidden fields y errores tienen unit coverage. *Evidencia: `test/rest-api/versions-rest.int.spec.ts` (creación draft, publish, edición draft aislada, autosave con revisión 200→100 descartando la obsoleta, listado paginado/depth, detalle, restore colección y global, errores 400/404/403, `drafts.validate` vs autosave, parity Local API).*
- [x] Cobertura Local API live con PostgreSQL y Mongo; suites unitarias `versions-api-test.ts`/`versions-drafts-test.ts` pasan con adapter de memoria. *Evidencia: `test/rest-api/versions-rest.int.spec.ts` compara Local API ↔ REST sobre config inyectada; `versions-adapter.int.spec.ts` ejecutado con PostgreSQL real y `mongod` temporal (2026-12-26); `pnpm test:versions` 16/16 con live PG+Mongo.*

## Fase 9 — Query options `joins` (L34.1, fields/join R5)

- [x] `JoinsOptions = false | Record<field, JoinQueryOptions>` (`limit?`/`where?`/`sort?`/`count?`) en `src/lib/local-api/types.ts` y aceptada por `find`/`findByID`/`findGlobal`.
- [x] `resolveJoins` devuelve `{docs, hasNextPage}` (+`totalDocs` con `count`) con probe `limit+1`, `defaultSort` y merge de `where`.
- [x] `skipJoins` interno (recursión cortada) y `joins: false` desactiva.

## Notas de verificación

- Ejecutar `pnpm typecheck` tras cada fase; `pnpm build` antes de cerrar la spec.
- La Local API no debe romper el contrato HTTP de `../rest-api/spec.md` (la suite de REST existente es la red de seguridad del refactor).
- **Resultados del cierre (2026-09-21):** `typecheck` y `build` verdes; `local-api-test` 57/57; suites verdes: `access-control` 30, `field-hooks` 29, `collection-hooks` 37, `global-hooks` 33, `hooks-overview` 26, `context` 28, `auth-hooks` 10, `oleada-*` OK.
- **`email-flow-test` no aplica en esta config**: asume modo dev sin `config.email` (raspa `[flexicms:email]` del log del server); con nodemailer SMTP real el email se envía y no se loguea. No es regresión del refactor. `ssr-check-docform` falla por resolución de `svelte/internal/server` desde un `data:` URL (tooling, ajeno a esta spec).
- **Hooks de prueba en `src/collections/posts.ts` y `src/collections/users.ts`:** se conservan como fixtures de las suites de hooks (varios `*-test.ts` asertan su salida).
