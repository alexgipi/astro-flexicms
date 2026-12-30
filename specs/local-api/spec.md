# Spec Local API — FlexiCMS

- **Referencia:** `docs/local-api/overview.md`, `docs/local-api/access-control.md`, `docs/local-api/outside-nextjs.md`, `docs/local-api/server-functions.md` (Payload)
- **Ámbito:** capa de operaciones programáticas (Local API) ejecutables desde Node, sin pasar por HTTP; instancia `flexicms` y `getFlexicms()`; parity de pipeline con REST.
- **Última actualización:** 2026-12-30
- **Estado:** ✅ CRUD, `joins`, uploads, `duplicate`/`duplicateFromID`, `findDistinct`, Versions/Drafts/Autosave, `locale`/`fallbackLocale` (L12, vía `configuration/localization/` F1–F3), `overrideLock` (L13), `permissions` en `auth` (L23) y `login` con `refreshToken` + `redeemRefreshToken` (L24/L42, `../authentication/refresh-tokens/`) implementados; generación de tipos cerrada (2026-12-12, `../../typescript/generating-types/`). Suites: `test/core/integration/versions-api-test.int.spec.ts`, `test/core/integration/versions-drafts-test.int.spec.ts`, `test/core/integration/localization-persistence.int.spec.ts`, `test/core/integration/auth-permissions.int.spec.ts` y `test/core/unit/refresh-tokens.unit.spec.ts`. Parity HTTP de Versions verificada (2026-12-26) en `test/rest-api/versions-rest.int.spec.ts` contra handlers REST reales y Local API.
- **Depende de:** `../access-control/spec.md`, `../hooks/{overview,context,collections,globals,fields}/spec.md`, `../queries/{depth,pagination,sort,where-operators,select}/spec.md`, `../authentication/spec.md`, `../rest-api/spec.md`, `../versions/spec.md`, `../fields/join/plan.md` (desbloqueado por esta spec). Uploads integra el contrato de archivo definido en `../upload/spec.md`.
- **Nomenclatura:** la instancia se llama **`flexicms`** (nunca `payload`), incluso en referencias de Payload en `docs/`.

## Requisitos

### 1. Instancia y acceso

- **L1** `getFlexicms()` — importable en cualquier lugar (`src/lib/flexi/index.ts`, junto a `defineConfig`). Devuelve una instancia singleton de la Local API. Sin argumentos, carga la config del proyecto (`flexicms.config.ts`); acepta `getFlexicms({ config })` opcional (scripts, tests, multi-config). Equivalente a `getPayload({ config })` de Payload.
- **L2** `req.flexicms` — dentro de hooks, access, validación y (futuros) custom endpoints, `req.flexicms` es la instancia con las operaciones disponibles (`req.flexicms.find`, `req.flexicms.sendEmail`, …), tal como se documenta en `docs/local-api/overview.md`. Sustituye al actual `FlexiCmsRef` minimal `{ config }` de `src/lib/flexi/context.ts`.
- **L3** La instancia expone métodos con parity de nombres de Payload: `find`, `findByID`, `count`, `create`, `update`, `delete`, `duplicate`, `findGlobal`, `updateGlobal`, `auth`, `login`, `redeemRefreshToken`, `forgotPassword`, `resetPassword`, `unlock`, `verifyEmail`, `sendEmail`. FlexiCMS añade `removeUploadFile` para quitar un binario conservando el documento; ver L14.2 y `../upload/spec.md`. Con Versions también expone las operaciones L37. `redeemRefreshToken` es la adición L42 (refresh tokens).
- **L4** Threading de `req` — las operaciones aceptan `req?: Request` opcional y lo propagan a `req.flexicms`/`req.context` de hooks y access (parity con `docs/local-api/overview.md` § Transactions). Sin `req` la operación funciona igual, con un contexto sintético.

### 2. Opciones comunes (tabla de `docs/local-api/overview.md`)

- **L5** `overrideAccess` — **default `true`**: las operaciones de Local API **saltan access control** por defecto. Con `overrideAccess: false` + `user` se respeta (ver `../access-control/spec.md` y `docs/local-api/access-control.md`).
- **L6** `user` — documento de usuario contra el que se evalúa access cuando `overrideAccess: false`.
- **L7** `context` — contexto compartido que reciben los hooks como `args.context`/`req.context` (misma referencia que `../hooks/context/spec.md`).
- **L8** `showHiddenFields` — default `false`. `true` incluye los campos ocultos en el resultado (hoy `stripHiddenFields` en `src/lib/auth/fields.ts`).
- **L9** `pagination: false` — en `find`, desactiva el cálculo de `totalDocs`/páginas (todavía aplica `limit`). Ver `../queries/pagination/spec.md`.
- **L10** `disableErrors` — default `false`. Con `true`, no lanza: `findByID` devuelve `null`, `find` devuelve array de docs vacío.
- **L11** `disableTransaction` — default `false`. Con `true` no inicializa transacción (el adapter la expone de forma opcional; `packages/db/src/types.ts`).
- **L12** `locale` / `fallbackLocale` — **Implementado** (2026-11-27, `configuration/localization/` F1–F3): aceptados en todas las operaciones de lectura/escritura, incluidas versions/globals; `fallbackLocale` admite locale, array, `false` y los tokens `'null'`/`'false'`/`'none'`; `locale: 'all'`/`'*'` devuelve los objetos por locale completos. Sin `localization` en la config, pasarlos lanza error 400 (`resolveLocaleContext`, `packages/core/src/localization/resolve.ts`). Evidencia: `test/core/integration/localization-persistence.int.spec.ts`.
- **L13** `overrideLock` — **Implementado** (2026-12-12, `../admin/locked-documents/`): aceptado en `update`/`delete`/`updateGlobal` (default `true` ignora locks; `false` falla con 423 si un lock vivo ajeno existe); en el bulk se respeta por fila. Evidencia: `test/core/integration/locked-documents.int.spec.ts` y `test/astro/ssr/locked-documents-admin.spec.ts`.

### 3. Operaciones de colección

- **L14** `create` — inserta y devuelve el doc resultante (tras defaults, slug, validación, casting, hooks, access si `overrideAccess:false`, populate/select). Acepta `data`, `depth`, `locale`, `user`, `overrideAccess`, `showHiddenFields`, `disableVerificationEmail` (auth), `duplicateFromID` (L14.3) y `draft?: boolean` cuando Drafts está habilitado (L37). La entrada de archivo `file`/`filePath` se especifica en L14.1 y `../upload/spec.md`.
- **L14.1** En colecciones upload, `create` acepta `file?: UploadFileInput` o `filePath?: string` (mutuamente excluyentes); las reglas de required, límites, metadata, storage y errores se definen en `../upload/spec.md` U3–U5. `filePath` solo aplica en runtimes Node.
- **L14.2** `removeUploadFile({ collection, id })` quita el binario/metadatos y conserva el documento. Respeta `update` access, hooks y lifecycle de storage según `../upload/spec.md` U3.11/U4.6.
- **L14.3** `duplicate({ collection, id })` copia el documento en uno nuevo. Acceso `read` sobre el origen y `create` sobre el resultante (no se añade una operación de access nueva). Los hooks de colección y de campo corren con `operation: 'duplicate'`, incluido `beforeDuplicate` por campo; no copia `id`/`createdAt`/`updatedAt`; solo los campos con unicidad efectiva (`unique`, respetando `disableUnique` en slugs) reciben el sufijo ` (Duplicated)`, reintentando ` (Duplicated N)` hasta 10 veces mientras el valor colisione (409 al agotar). `admin.useAsTitle` solo se sufija si el campo que lo implementa ya es único. `create` acepta `duplicateFromID` para partir del documento origen y aplicar `data` encima; ejecuta `beforeDuplicate` por campo y sufija ` (Duplicated)` (con reintento ` (Duplicated N)`) en los campos con unicidad efectiva, respetando `disableDuplicate` en la colección. En colecciones upload los metadatos los deriva el storage, así que requiere `file`/`filePath`.
- **L14.4** `POST /api/{col}/{id}/duplicate` delega en `duplicate` (L33) y conserva `201 { message, doc }` junto a los códigos de error.
- **L15** `find` — lista paginada `{ docs, totalDocs, limit, totalPages, page, pagingCounter, hasPrevPage, hasNextPage, prevPage, nextPage }`. Acepta `where`, `sort`, `limit`, `page`, `depth`, `select`, `populate`, `pagination` y `draft?: boolean` (L37). (Al recibir `pagination:false`, respuesta sin metadata de páginas.)
- **L16** `findByID` — doc por `id`, o `null` con `disableErrors`. Acepta `depth`, `select`, `populate`, `showHiddenFields` y `draft?: boolean` (L37).
- **L17** `count` — `{ totalDocs }` sobre `where`; en colecciones con `trash: true` excluye los documentos en papelera salvo `trash: true` (misma visibilidad que `find`). REST `GET /api/{col}/count` acepta `?trash=true`.
- **L18** `findDistinct` — `{ values, field, totalDocs, perPage }` + metadata de paginación. Acepta `field` (columna real de la colección, obligatoria), `where`, `trash?` (excluye papelera por defecto, `true` la incluye), `sort` (array `SortKey` o string con el nombre del campo, parity Payload), `limit`, `page`/`offset`, `overrideAccess`/`user`/`context`. Aplica el access de lectura de la colección y el field access del campo: con `overrideAccess: false`, una colección sin `read` (403) o un campo con `access.read` denegado (403) no devuelve valores; un `field` inexistente es 400. Los valores `null` se excluyen para que `values` y `totalDocs` sean coherentes. Requiere `DatabaseAdapter.distinct` (postgres: `SELECT DISTINCT` + `COUNT(DISTINCT)`; mongo: `distinct` nativo con orden/paginación resueltos en memoria); si el adaptador no lo expone, la operación falla con 500 indicando el requisito.
- **L19** `update` por ID — devuelve el doc actualizado (idem pipeline de create). Acepta `draft?: boolean` y `autosave?: boolean` según L37–L38.
- **L19.1** En colecciones upload, `update` acepta opcionalmente `file` o `filePath` para reemplazar el binario. Sin archivo conserva el existente; `file` y `filePath` son mutuamente excluyentes. Los updates por `where` no aceptan reemplazo de archivo en la primera versión (ver `../upload/spec.md` U3/U4).
- **L20** `update` por `where` — devuelve `{ docs, errors }` (un error por doc incluye su `id`), como `../rest-api/spec.md` R3.
- **L21** `delete` por ID — devuelve el doc eliminado.
- **L22** `delete` por `where` — devuelve `{ docs, errors }`.

### 4. Operaciones de auth (colecciones con `auth: true`, ver `../authentication/spec.md`)

- **L23** `auth` — equivalente a `/me`: a partir de `headers`, devuelve `{ user, permissions, responseHeaders }` y deja constancia del token/sesión vigentes. **`permissions` implementado (2026-12-16):** mapa completo calculado siempre con `resolveAccess` sobre todas las colecciones/globals de la config (excluidas las internas), con `canAccessAdmin`, `collections[slug].{create,read,update,delete}` (+ `admin`/`unlock`/`readVersions` cuando aplica) y `globals[slug].{read,update}` (+ `readVersions`). Cada entrada es `{ permission: boolean, where?: Where }`; los `Where` se reflejan como política, sin ejecutarlos contra documentos (`id`/`data`/`doc`/`siblingData` indefinidos, parity Access Operation de Payload). Sin sesión, `permissions: null`. Evidencia: `test/core/unit/auth-permissions.unit.spec.ts`, `test/core/integration/auth-permissions.int.spec.ts` y `test/astro/integration/access-operation.int.spec.ts` (`/api/{col}/me` y `POST /api/access`).
- **L24** `login` — devuelve `{ token, user, exp }`, sin manipular cookies (eso es responsabilidad de la capa HTTP). Cuando la colección tiene `auth.refreshTokens` activo añade `refreshToken?: string` (RT11); la Local API lo expone aunque `removeTokenFromResponses` esté activo (RT13).
- **L25** `forgotPassword` — devuelve el token de reset generado (y envía el email si hay adapter).
- **L26** `resetPassword` — devuelve `{ token, user }` con la nueva sesión.
- **L27** `unlock` — desbloquea el usuario; devuelve booleano de éxito.
- **L28** `verifyEmail` — verifica con el token; devuelve booleano.
- **L42** `redeemRefreshToken({ collection, refreshToken, context?, req? })` — valida y rota un refresh token con las mismas reglas que RT18–RT19 de `../authentication/refresh-tokens/spec.md` (incluida la revocación por reuso), sin manipular cookies ni ejecutar hooks `refresh`/`afterRefresh`, y sin aplicar `removeTokenFromResponses`. Devuelve `{ collection, user, token, exp, refreshToken }` o `null` si el token es inválido/reuso/sesión inválida; los errores de colección/configuración lanzan como el resto de la Local API. Funciona aunque `auth.refreshTokens` sea `false` si `useSessions` está activo (RT28); con `useSessions: false` devuelve `null`.

### 5. Globals

- **L29** `findGlobal` — devuelve el doc del global por `slug` (con create implícito de defaults si no existe). Acepta `depth`, `select`, `populate`, `joins`, `showHiddenFields`, `overrideAccess`, `user` y `draft?: boolean` (L37).
- **L30** `updateGlobal` — actualiza por `slug`; devuelve el doc resultante. Acepta `draft?: boolean` y `autosave?: boolean` según L37–L38.

### 5.1 Versions, drafts y autosave

- **L37** Con `versions.drafts` habilitado, `create`, `update`, `find`, `findByID`, `findGlobal` y `updateGlobal` aceptan `draft?: boolean`. Su semántica completa (primer create, versiones draft, publicación por `_status`, validación, lectura de la versión más reciente, Access Control) es la de `../versions/spec.md` V4–V5; Local API no reimplementa una semántica distinta.
- **L38** Los updates de colección (por ID y `where`) y `updateGlobal` aceptan `autosave?: boolean`. Solo marca/reutiliza una versión de autosave cuando Versions, Drafts y Autosave están activados; no crea una versión nueva por cada guardado sucesivo. `autosaveRevision?: number` es un guard interno opcional para ordenar requests Admin/REST fuera de orden; no modifica la semántica pública de snapshots. Ver `../versions/spec.md` V5–V6.
- **L39** Métodos de colección: `findVersions({ collection, depth, page, limit, where, sort, locale, fallbackLocale, user, overrideAccess, showHiddenFields })`, `findVersionByID({ collection, id, depth, locale, fallbackLocale, user, overrideAccess, showHiddenFields })` y `restoreVersion({ collection, id, depth, user, overrideAccess, showHiddenFields })`. Métodos de global: `findGlobalVersions({ slug, depth, page, limit, where, sort, locale, fallbackLocale, user, overrideAccess, showHiddenFields })`, `findGlobalVersionByID({ slug, id, depth, locale, fallbackLocale, user, overrideAccess, showHiddenFields })` y `restoreGlobalVersion({ slug, id, depth, user, overrideAccess, showHiddenFields })`. Los argumentos `locale`/`fallbackLocale` están implementados (L12): el snapshot se presenta al locale pedido y `restoreVersion` preserva el objeto por locale completo.
- **L40** `findVersions`/`findGlobalVersions` devuelven resultado paginado estándar; cada versión contiene `id`, `version` (snapshot del documento), `autosave`, timestamps y `parent` solo para colección. `findVersionByID`/`findGlobalVersionByID` devuelven una versión; restore devuelve el documento resultante. Errores y opciones comunes conservan el contrato Local API (L5–L11/L35).
- **L41** Con `overrideAccess:false`, las operaciones de lectura de versiones evalúan `readVersions`; restore requiere además permiso `update` del documento/global. `readVersions` se define en `../versions/spec.md` y se evalúa también para las vistas Admin.

### 6. Pipeline y parity con REST

- **L31** La Local API ejecuta **el mismo pipeline** que las rutas REST actuales (access, hooks de colección/global/campo, defaults, slug autogenerado, validación, casting, `parseWhere`, `populate`, `select`, paginación, auth fields).
- **L32** Reutiliza los mismos componentes, sin duplicarlos: `buildAccessRequest`/`resolveAccess` (`src/lib/access/resolve-access.ts`), `createHookContext`/`buildHookRequest` (`src/lib/hooks/context.ts`), `runFieldHooks` (`src/lib/hooks/fields.ts`), `parseWhere`/`resolveNestedWhere`, `parseSelect`/`parsePopulate`/`resolveSelectColumns` (`src/lib/select.ts`), `paginationMeta` (`src/lib/pagination.ts`), `buildRecord`/`buildPatch` (`src/lib/casting.ts`), DB adapter (`packages/db/src/types.ts`).
- **L33** Las rutas REST se refactorizan para delegar en la Local API y conservar exactamente el contrato HTTP actual (`../rest-api/spec.md`): envolturas `{ message, doc }`, `{ docs, errors }`, errores `{ errors: [...] }`. La Local API es la capa subyacente; REST es el adaptador HTTP sobre ella.
- **L34** Esta capa desbloquea `../fields/join/plan.md` (G2: "capa de queries/read reutilizable") y las operaciones internas de `../queries/*`.
- **L34.1** Opción común `joins` en `find`/`findByID`/`findGlobal` (fields/join R5): `JoinsOptions = false | Record<field, {limit?, where?, sort?, count?}>`; cada join devuelve `{docs, hasNextPage}` (+`totalDocs` con `count`). `skipJoins` interno corta la recursión entre joins.

### 7. Errores y tipado

- **L35** La Local API **lanza errores tipados** (misma semántica y mensajes que los canónicos de REST: `You are not allowed to perform this action.`, `The requested resource was not found.`, validación, …). No usa la envoltura HTTP `{ errors }`; eso lo aplica la capa REST. `disableErrors` (L10) convierte errores de operación en `null`/`[]`.
- **L36** El tipado TypeScript de los argumentos incrementales se deriva de la config (`FlexiCmsConfig`, `Collection`, `Global`, `Where`, `SelectType`…). **Cerrado (2026-12-12):** los tipos por documento se generan con `flexicms generate:types` (`../../typescript/generating-types/`). `GeneratedTypes` (`packages/core/src/flexi/types.ts`) se aumenta desde `flexicms-types.ts` sobre `@flexicms/core/flexi/types` y los overloads de `packages/core/src/local-api/types.ts` devuelven el documento tipado por slug; evidencia `test/typescript/typed-local-api.check.ts` (`pnpm test:types`, con `@ts-expect-error` verificados) y `templates/basic/flexicms-types.ts`.

## Criterios de aceptación (Definition of Done)

- [x] L1–L4: `getFlexicms()` singleton + `req.flexicms` + métodos + threading de `req`.
- [x] L2–L4: `req.flexicms` en hooks/access sustituye al `FlexiCmsRef` minimal.
- [x] L5–L8: `overrideAccess`/`user`/`context`/`showHiddenFields`.
- [x] L9–L11: `pagination:false`, `disableErrors`, `disableTransaction`.
- [x] L14–L22: operaciones CRUD de colección completas para datos sin archivo.
- [x] L14.1/L19.1/L14.2: entrada, reemplazo y eliminación independiente del binario en colecciones upload, cubiertos por `../upload/tasks.md`.
- [x] L14.3/L14.4: `duplicate` + `duplicateFromID` en la Local API, con la ruta REST delegando y los hooks con `operation: 'duplicate'`.
- [x] L23–L28: operaciones de auth. L23 incluye el mapa `permissions` (shape fijado, reflexión de `Where` y `canAccessAdmin`), con `GET /api/{col}/me` y `POST /api/access` sirviendo el mismo mapa.
- [x] L24/L42: `refreshToken` en `login` y `redeemRefreshToken` (2026-12-30, `../authentication/refresh-tokens/`); evidencia `test/core/unit/refresh-tokens.unit.spec.ts`.
- [x] L29–L30: globals.
- [x] L31–L33: parity de pipeline y refactor de REST para delegar (suite de REST sigue verde).
- [x] L35: semántica de errores lanzados.
- [x] L18: `findDistinct` en la Local API con `DatabaseAdapter.distinct` (postgres + mongo) y el mismo access control de lectura que `find`.
- [x] L37–L41: argumentos `draft`/`autosave`, seis operaciones Local API de versiones y enforcement de `readVersions`/restore; contrato completo en `../versions/spec.md`.
- [x] L12: `locale`/`fallbackLocale` implementados vía `configuration/localization/` (F1–F3, 2026-11-27); `../rest-api/` R17/R18 cerrados en el mismo commit.
- [x] L13: `overrideLock` cerrado por `../admin/locked-documents/` (2026-12-12; `test/core/integration/locked-documents.int.spec.ts`); [x] L36: cerrado por `../../typescript/generating-types/` (2026-12-12, ver `test/typescript/typed-local-api.check.ts`).
- [x] `duplicate`/`duplicateFromID` (L14.3/L14.4) ya no bloquean nada: `../hooks/fields/` cierra su pendiente de `beforeDuplicate`.

## Desviaciones y decisiones de implementación

- **Nomenclatura:** la instancia se llama `flexicms`, expuesta como `req.flexicms`, `flexicms.find/…` y `getFlexicms()`. Los nombres de opciones (`overrideAccess`, `disableErrors`, …) mantienen parity con Payload.
- **`getFlexicms()` sin argumentos carga la config del proyecto**; `{ config }` es opcional (scripts/tests/multi-config). A diferencia de Payload (que exige config), FlexiCMS es un proyecto único que ya define `flexicms.config.ts` con `defineConfig`.
- **Singleton por proceso.** Inicializa el adapter de DB y `ensureSchema` una sola vez; reentrante para hooks/access internos (no re-inicializar en cada operación).
- **`auth`/`login`/… no manipulan cookies ni sesiones HTTP**: devuelven datos (token, user, exp); la capa REST (`src/lib/auth/operations.ts`) conserva la parte de cookies/strategy. `logout` y el `refresh` clásico por access token no son operaciones de Local API porque solo modifican cookies/sesiones; el canje de refresh tokens sí se expone como `redeemRefreshToken` (L42) porque es una operación de credenciales reutilizable por servidor/plugins (sin cookies ni hooks).
- **Errores:** la Local API lanza; REST envuelve en `{ errors: [{ message }] }` (`src/lib/api/errors.ts`).
- **IDs y fechas:** `id` string (UUID) y `createdAt`/`updatedAt` camelCase, como el resto de FlexiCMS (`../rest-api/spec.md` § Desviaciones).
- **`permissions` en `auth` (L23, 2026-12-16):** calculado siempre, como en el snippet de `docs/local-api/overview.md`. Las access fns se ejecutan sin documento; un `Where` se refleja en `where` con `permission: true` (es una política, no un check por doc). Se omiten las tablas/globales internos (`flexicms_sessions`, `flexicms_jobs`, `flexicms_jobs_stats`, `flexicms_locks`). No se refleja el mapa de **campos** (parte de la doc de Payload): los formularios del Admin ya evalúan field access por separado (`../../access-control/spec.md` E8); queda como seguimiento si se quiere paridad total. Sin sesión, la Local API devuelve `permissions: null` y el endpoint REST `/api/access` devuelve el mapa con todo denegado.
- **Generación de tipos** de documentos cerrada (2026-12-12, `../../typescript/generating-types/`; `L36`). `locale`/`fallbackLocale` **implementados** (L12), igual que `overrideLock` (L13), la entrada de archivos `file`/`filePath`, `removeUploadFile`, `duplicate`/`duplicateFromID` y `findDistinct` (L14.1–L14.4, L18).
- **`findDistinct` (L18)**: `perPage` se devuelve como alias de `limit` porque es el nombre que usa Payload en esta operación; el resto de la Local API expone `limit`. `sort` acepta tanto `SortKey[]` como un string con el nombre del campo (Payload). Se excluyen los valores `null` (`SELECT DISTINCT` los traería y `COUNT(DISTINCT)` no los cuenta, así que sin el filtro `values` y `totalDocs` serían incoherentes). Solo se admiten columnas reales (`knownColumns`), no rutas dentro de `group`/`array`/`blocks` (una sola columna JSONB): un `field` compuesto o inexistente es 400. En mongo, orden y paginación se resuelven en memoria replicando el `ORDER BY` de postgres, incluidos los nulos.
- **`docs/local-api/server-functions.md`** describe React Server Functions (Next.js). En Astro no aplica esa forma concreta; se considera cubierto el concepto por `getFlexicms()` importable desde prerender/middleware/server.
- **`disableErrors` (L10) extendido a `count` y `findGlobal`** (además de `find`/`findByID` del texto): `count`→`{totalDocs: 0}`, `findGlobal`→`null`. No rompe el contrato; amplía el comportamiento seguro de lecturas.
- **REST `findGlobal`** ya no devuelve 404 si el registro global falta: crea los defaults (L29). Cambio de contrato respecto a la ruta anterior, alineado con la spec.
- **Las lecturas REST ahora filtran campos `hidden`** en GET list/by-id (antes solo create/update/delete los ocultaban): corrige la exposición de campos auth ocultos (por ejemplo `password`/`_verificationToken`).
- **`update`/`delete` multi-doc** abren transacción cuando el adapter la soporta y `disableTransaction` no la desactiva (parity con L11; la ruta anterior no usaba transacción).
- **`auth` acepta `headers`** (además de `req`) y construye el `Request` sintético si hace falta (spec L23 "desde headers").
