# Tasks Local API — FlexiCMS

Checklist de ejecución. Ver `plan.md` para el enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-09-24
- **Estado: CRUD y joins implementados (F1–F9); uploads aún pendiente.** Verificación registrada: `pnpm typecheck` y `pnpm build` verdes; suites de hooks/access/REST verdes contra el dev server (`scripts/*-test.ts`); `scripts/local-api-test.ts` 88/88 (unit + parity + joins) y `scripts/joins-test.ts` 22/22.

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
- [x] `login`, `forgotPassword` (token), `resetPassword` (`{ token, user }`), `unlock`, `verifyEmail`, `auth` (desde `headers` → `{ user, responseHeaders }`).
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

- [x] `scripts/local-api-test.ts`: unit de `getFlexicms` singleton + cada op contra DB de test (57/57 verdes).
- [x] Parity: misma seed + misma query vía Local API y vía HTTP (REST) → mismo contrato de datos.
- [x] Auth hooks siguen ejecutándose correctamente al invocar `login`/`auth`/etc. vía Local API.
- [x] `pnpm typecheck` + build + suites de REST y hooks verdes.

## Pendientes (no bloquean)

- [ ] L12 `locale`/`fallbackLocale` — requiere i18n.
- [ ] L13 `overrideLock` — requiere locks.
- [ ] L18 `findDistinct` — requiere `distinct`/agregaciones en adapter.
- [ ] L14.1/L19.1 `file`/`filePath` para uploads — implementar según `../upload/tasks.md`, manteniendo parity REST ↔ Local API.
- [ ] L14 `duplicateFromID` — requiere op `duplicate`. **Impacto colateral:** mientras no exista, el field hook `beforeDuplicate` (fase implementada en `src/lib/hooks/fields.ts`) solo es alcanzable por el endpoint REST `src/pages/api/[col]/[id]/duplicate.ts`; la Local API no puede dispararlo (ver `../fields/common/tasks.md` Fase 7).
- [ ] L23 `permissions` en `auth` — acceso/permissions.
- [ ] L36 generación de tipos por documento — requiere generador de tipos.

## Fase 9 — Query options `joins` (L34.1, fields/join R5)

- [x] `JoinsOptions = false | Record<field, JoinQueryOptions>` (`limit?`/`where?`/`sort?`/`count?`) en `src/lib/local-api/types.ts` y aceptada por `find`/`findByID`/`findGlobal`.
- [x] `resolveJoins` devuelve `{docs, hasNextPage}` (+`totalDocs` con `count`) con probe `limit+1`, `defaultSort` y merge de `where`.
- [x] `skipJoins` interno (recursión cortada) y `joins: false` desactiva.

## Notas de verificación

- Ejecutar `pnpm typecheck` tras cada fase; `pnpm build` antes de cerrar la spec.
- La Local API no debe romper el contrato HTTP de `../rest-api/spec.md` (la suite de REST existente es la red de seguridad del refactor).
- **Resultados del cierre (2026-09-21):** `typecheck` y `build` verdes; `local-api-test` 57/57; suites verdes: `access-control` 30, `field-hooks` 29, `collection-hooks` 37, `global-hooks` 33, `hooks-overview` 26, `context` 28, `auth-hooks` 10, `oleada-*` OK.
- **`email-flow-test` no aplica en esta config**: asume modo dev sin `config.email` (raspa `[flexicms:email]` del log del server); con nodemailer SMTP real el email se envía y no se loguea. No es regresión del refactor. `ssr-check-docform` falla por resolución de `svelte/internal/server` desde un `data:` URL (tooling, ajeno a esta spec).
- **Hooks temporales en `flexicms.config.ts` (posts/users):** se conservan como fixtures de las suites de hooks (varios `*-test.ts` asertan su salida).