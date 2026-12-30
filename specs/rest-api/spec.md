# Spec REST API — FlexiCMS

- **Referencia:** `docs/rest-api/overview.mdx` (Payload)
- **Ámbito:** REST API únicamente (colecciones, auth, globals, custom endpoints, method override).
- **Última actualización:** 2026-12-26
- **Estado:** ✅ CRUD, parámetros de consulta, auth, globals, custom endpoints, method override, `locale`/`fallback-locale` (R17/R18, vía `configuration/localization/` F1–F3) y Versions/Drafts/Autosave (R40–R46) implementados (37/38 del contrato previo + R40–R46); HTTP E2E de Versions verificado (2026-12-26) en `test/rest-api/versions-rest.int.spec.ts`.

## Requisitos

### 1. Operaciones CRUD de colecciones

Rutas montadas bajo `/api/{collection-slug}`:

- **R1** GET `/api/{col}` — Find (lista paginada) — responde `{ docs, totalDocs, limit, totalPages, page, pagingCounter, hasPrevPage, hasNextPage, prevPage, nextPage }`.
- **R2** POST `/api/{col}` — Create — responde `{ message, doc }` (201).
- **R3** PATCH `/api/{col}` — Update all (por `where`) — responde `{ docs, errors }`. Soporta todos los operadores `where` (JSON y query-string Payload) — ver `../queries/where-operators/spec.md`.
- **R4** DELETE `/api/{col}` — Delete all (por `where`) — responde `{ docs, errors }`.
- **R5** GET `/api/{col}/count` — Count — responde `{ totalDocs }`.
- **R6** GET `/api/{col}/{id}` — Find By ID.
- **R7** PATCH `/api/{col}/{id}` — Update By ID — responde `{ message: 'Updated successfully.', doc }`.
- **R8** DELETE `/api/{col}/{id}` — Delete By ID — responde con el doc eliminado (200).

### 1.1 Multipart y serving de uploads

El contrato completo de archivos, Local API y storage está en `../upload/spec.md`.

- **R37** POST/PATCH por ID de una colección con uploads acepta `multipart/form-data` con un único campo `file` y `_payload` JSON. REST convierte el body a argumentos de la Local API; validación, hooks, metadata y storage no se implementan en una ruta paralela.
- **R38** Si la colección no tiene uploads, el campo multipart `file` se rechaza. PATCH bulk por `where` no acepta binario en la primera versión; bulk upload de Admin crea una operación por archivo.
- **R39** GET `/api/{col}/{id}/file` sirve el binario mediante el adapter configurado y comprueba el `read` access de la colección antes de leerlo. Una URL directa de proveedor requiere opt-in de `disableAccessControl` según `../upload/spec.md` U6.

### 2. Parámetros de consulta REST

- **R9** `depth` — en list, find-by-id y globals. Máximo duro `8` — ver `../queries/depth/spec.md`.
- **R10** `limit` — default `10`, máx `100`. Base de la paginación — ver `../queries/pagination/spec.md`.
- **R11** `page` — default `1`. Se traduce a offset internamente.
- **R12** `offset` — extensión propia (no está en el doc de Payload). Si se pasa junto a `page`, prevalece `offset`.
- **R13** `sort` — campo único con `-campo` para descendente, multi-campo por coma/array. Default `createdAt` desc — ver `../queries/sort/spec.md`.
- **R14** `where` — todos los operadores (JSON y query-string Payload) — ver `../queries/where-operators/spec.md`. **Nota:** los operadores geo (`near`/`within`/`intersects`) están implementados (REST y Local API; postgres via reescritura, mongo nativo) — ver `../queries/geo-operators/spec.md`.
- **R15** `select` — proyección include/exclude, `id` siempre incluido; aplica a list, find-by-id y globals — ver `../queries/select/spec.md`.
- **R16** `populate` — limitación de campos en poblaciones y override de `defaultPopulate` — ver `../queries/select/spec.md`.
- **R17** `locale` — **Implementado** (2026-11-27, `configuration/localization/` F3): `?locale=` en todos los endpoints de colecciones, globals y versions (incluido `duplicate` y el method override). Acepta un locale configurado o `'all'`/`'*'` (objeto por locale completo). Sin `localization` en la config, responder 400 (R7.4 de `configuration/localization/spec.md`). Evidencia: `packages/core/src/localization/rest.ts` + rutas `packages/astro/src/pages/api/**`; `test/rest-api/localization-rest.int.spec.ts`.
- **R18** `fallback-locale` — **Implementado** (2026-11-27): `?fallback-locale=` acepta un locale válido o `'null'`/`'false'`/`'none'` para deshabilitar el relleno; misma superficie que R17.
- **R19** `joins` — se resuelven cuando el formato de la colección define campos tipo `join` (spec `../fields/join/spec.md`). REST delega en la Local API (misma resolución, acceso y selección que `find`) y devuelve `{docs, hasNextPage}` (+`totalDocs` con `count`). Query options por join: `?joins[field][limit|sort|where|count]=...` y `?joins=false` para desactivar — ver `../fields/join/spec.md` R5.
- **R40** `draft` — cuando Drafts está habilitado, el query parameter booleano se mapea a la opción Local API `draft` en POST/PATCH/GET de colección (`/api/{col}`, `/api/{col}/{id}`) y GET/POST de global (`/api/globals/{slug}`). Ejemplos: `POST /api/{col}?draft=true`, `PATCH /api/{col}/{id}?draft=true`, `GET /api/{col}/{id}?draft=true`. La semántica de creación inicial, updates, `_status`, lectura y publicación es exactamente la de `../versions/spec.md` V4–V5. El query parameter no es un mecanismo de autorización.
- **R41** `autosave` — query parameter booleano en los endpoints REST de update (`PATCH /api/{col}`, `PATCH /api/{col}/{id}`, `POST /api/globals/{slug}`); se traduce a `autosave` de la Local API y tiene efecto solo si Versions, Drafts y Autosave están configurados. Para autosaves Admin, el header interno `X-FlexiCMS-Autosave-Revision` evita que una request antigua sobrescriba una nueva; REST no implementa almacenamiento paralelo.

### 3. Auth Operations

Endpoints habilitados para colecciones con auth. **No existe ningún soporte de auth** (ni config `auth` en colecciones, ni tipo de campo `password`, ni JWT, ni middleware). El sistema de auth completo está especificado en `../authentication/spec.md`. Los 8 endpoints siguientes están pendientes:

- **R20** POST `/api/{users}/login`. Con `auth.refreshTokens` activo la respuesta 200 incluye `refreshToken` (salvo `removeTokenFromResponses`); ver `../authentication/refresh-tokens/spec.md` RT11–RT13.
- **R21** POST `/api/{users}/logout`.
- **R22** POST `/api/{users}/unlock`.
- **R23** POST `/api/{users}/refresh-token`. Con body `{ refreshToken }` (string no vacío) sigue el contrato de refresh tokens de `../authentication/refresh-tokens/spec.md` RT15–RT22: no exige access token vigente, responde 200 `{ message, refreshedToken, exp, refreshToken, user }` o 403 genérico en token inválido/reuso, y `removeTokenFromResponses` elimina `refreshedToken`/`exp`/`refreshToken`. Sin `refreshToken` en el body conserva el flujo D4 actual (401 si el access token/cookie no es válido).
- **R24** POST `/api/{users}/verify/{token}`.
- **R25** GET `/api/{users}/me`.
- **R26** POST `/api/{users}/forgot-password`.
- **R27** POST `/api/{users}/reset-password`.

### 4. Globals

- **R28** GET `/api/globals/{slug}` — Get Global.
- **R29** POST `/api/globals/{slug}` — Update Global (Payload usa `POST`).

### 4.1 Versions, drafts y autosave

- **R42** Colecciones: `GET /api/{col}/versions` lista versiones paginadas; `GET /api/{col}/versions/{id}` obtiene una versión; `POST /api/{col}/versions/{id}` restaura la versión.
- **R43** Globals: `GET /api/globals/{slug}/versions` lista versiones paginadas; `GET /api/globals/{slug}/versions/{id}` obtiene una versión; `POST /api/globals/{slug}/versions/{id}` restaura la versión.
- **R44** La lista usa los query options de paginación/consulta soportados por la Local API (`limit`, `page`, `sort`, `where`, `depth`, etc.) y devuelve el envelope paginado estándar; get-by-ID devuelve el snapshot y metadata; restore devuelve el documento restaurado con la envoltura `{ message, doc }`. Los IDs son strings FlexiCMS.
- **R45** Las rutas de consulta/listado/get-by-ID aplican `readVersions`; restore requiere además update access del documento/global destino. Si access deniega, se conserva el envelope y los códigos canónicos de errores R35–R36. Las rutas no revelan contador ni existencia de versiones no autorizadas.
- **R46** Todos los endpoints REST de Versions delegan en las operaciones de `../local-api/spec.md` L37–L41. Rutas `/versions` requieren Versions; `draft` requiere Drafts; `autosave` requiere Autosave. Si la feature necesaria no está habilitada, la API devuelve un error de configuración/operación coherente con las rutas existentes, no datos vacíos que simulen éxito.

### 5. Custom Endpoints

- **R30** `endpoints` a nivel de config — implementado (`config.endpoints`, despachado por `tryDispatchCustom` con los segmentos tras `/api`).
- **R31** `endpoints` en colecciones — implementado (`collection.endpoints`, despachado con los segmentos tras `/api/{slug}`).
- **R32** `endpoints` en globals — implementado (`global.endpoints`, despachado con los segmentos tras `/api/globals/{slug}`).
- **R33** Helpers (`addDataAndFileToRequest`, `addLocalesToRequestFromData`, `headersWithCors`) — implementados y exportados en `src/lib/flexi/index.ts`. `req.locale`/`req.fallbackLocale` se rellenan desde `req.data`; quedan sin valor cuando el body no aporta locale (el locale de contenido se resuelve por `../configuration/localization/spec.md` R7).

### 6. Method Override para GET

- **R34** Cabecera `X-Flexicms-HTTP-Method-Override: GET` — un `POST` con esa cabecera se ejecuta como el `GET` equivalente. Implementado en `src/lib/api/method-override.ts` y aplicado en `src/pages/api/[col].ts` (POST → find), `src/pages/api/[col]/[id].ts` (POST → findByID) y `src/pages/api/globals/[global].ts` (POST → findGlobal).
  - `application/x-www-form-urlencoded` (o sin body): los parámetros del body se leen como query string y se combinan con los que ya venían en la URL.
  - `application/json`: solo `POST /api/{col}/{id}`, y las opciones se leen bajo la propiedad `data` (parity con `docs/rest-api/overview.mdx`). En la lista de colecciones y en globals, un body JSON con override responde 400.
  - Sin la cabecera, `POST /api/{col}` y `POST /api/globals/{global}` conservan su semántica de create/update; `POST /api/{col}/{id}` responde 405 con la envoltura de R35.
  - El `req` que reciben hooks y access es un `GET` sintético (sin las cabeceras del body ya consumido), así que el pipeline de lectura es idéntico al de un `GET` real.

### 7. Formato de errores

- **R35** Todo error REST responde con la envoltura de Payload `{ "errors": [{ "message": string }] }` (parity con `formatErrors`). No se usa `{ "error": string }`. Centralizado en `src/lib/api/errors.ts`.
- **R36** `403` (access denegado) → `You are not allowed to perform this action.`; `404` (recurso inexistente o no visible por constraint) → `The requested resource was not found.`. Los mensajes de validación/negocio conservan su texto.

## Criterios de aceptación (Definition of Done)

- [x] R1–R8: CRUD JSON de colecciones.
- [x] R37–R39: multipart, rechazo de archivo en colección normal y serving protegido; cobertura HTTP inicial en `../upload/tasks.md` y `pnpm test:uploads:http`.
- [x] R9–R16: `depth`, `limit`, `page`, `offset`, `sort`, `where`, `select`, `populate`.
- [x] R19: `joins` (tipo `join` implementado; REST delega en la Local API).
- [x] R40–R41: parámetros REST `draft`/`autosave` delegados en Local API, con la semántica de `../versions/spec.md` (`src/pages/api/[col].ts`, `[id].ts`, `globals/[global].ts`).
- [x] R42–R46: endpoints REST de versiones para colecciones/globals, paginación, restore y `readVersions` (`src/pages/api/**/versions*`). HTTP E2E específico pendiente.
- [x] R17–R18: `locale`, `fallback-locale` — implementados vía `configuration/localization/` (F3, 2026-11-27) en colecciones, globals y versions; verificación en `test/rest-api/localization-rest.int.spec.ts` (handler-level, sin dev server) y la suite live correspondiente cuando `TEST_LIVE` esté activo.
- [x] R20–R27: Auth (`config.auth`, campo `password`, JWT `local-jwt`, cookies, API keys, sesiones). Implementado en `../authentication/`.
- [x] R28–R29: Globals.
- [x] R30–R33: Custom endpoints (`endpoints` en config/colecciones/globals, `req.routeParams`, `req.flexicms`, `req.user`, helpers R33). Verificación en `pnpm test:endpoints`.
- [x] R34: Method override (`X-Flexicms-HTTP-Method-Override: GET`) en `[col]`, `[col]/[id]` y `globals/[global]`, con body form-urlencoded y JSON solo en findByID. Verificación en `pnpm test:method-override`.
- [x] R35–R36: envoltura de error `{ errors: [{ message }] }` y mensajes canónicos.

## Desviaciones globales del contrato

- **Formas de respuesta:** colecciones alineadas con Payload (`{ message, doc }` en create/update, doc en delete). Globals responden con el doc directo, como espera Payload.
- **IDs y fechas:** Payload usa `id` ObjectId y `createdAt`/`updatedAt` camelCase; FlexiCMS usa `id` string (UUID) y `createdAt`/`updatedAt` camelCase.
- `offset` y el tope `MAX_LIMIT` son extensiones/protecciones propias.
- **Method override (R34) con cabecera propia:** FlexiCMS acepta `X-Flexicms-HTTP-Method-Override: GET` y no la cabecera `X-Payload-HTTP-Method-Override` de Payload, siguiendo la nomenclatura del proyecto (la instancia es `flexicms`, nunca `payload`).
- GraphQL no forma parte de REST API ni del alcance de Versions; las operaciones GraphQL de Payload quedan diferidas en `../versions/spec.md` V9.
