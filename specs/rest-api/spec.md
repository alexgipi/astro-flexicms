# Spec REST API — FlexiCMS

- **Referencia:** `docs/rest-api/overview.mdx` (Payload)
- **Ámbito:** REST API únicamente (colecciones, auth, globals, custom endpoints, method override).
- **Última actualización:** 2026-09-24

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
- **R17** `locale` — no hay soporte de localización. **Pendiente.**
- **R18** `fallback-locale` — no hay soporte de localización. **Pendiente.**
- **R19** `joins` — se resuelven cuando el formato de la colección define campos tipo `join` (spec `../fields/join/spec.md`). REST delega en la Local API (misma resolución, acceso y selección que `find`) y devuelve `{docs, hasNextPage}` (+`totalDocs` con `count`). Query options por join: `?joins[field][limit|sort|where|count]=...` y `?joins=false` para desactivar — ver `../fields/join/spec.md` R5.

### 3. Auth Operations

Endpoints habilitados para colecciones con auth. **No existe ningún soporte de auth** (ni config `auth` en colecciones, ni tipo de campo `password`, ni JWT, ni middleware). El sistema de auth completo está especificado en `../authentication/spec.md`. Los 8 endpoints siguientes están pendientes:

- **R20** POST `/api/{users}/login`.
- **R21** POST `/api/{users}/logout`.
- **R22** POST `/api/{users}/unlock`.
- **R23** POST `/api/{users}/refresh-token`.
- **R24** POST `/api/{users}/verify/{token}`.
- **R25** GET `/api/{users}/me`.
- **R26** POST `/api/{users}/forgot-password`.
- **R27** POST `/api/{users}/reset-password`.

### 4. Globals

- **R28** GET `/api/globals/{slug}` — Get Global.
- **R29** POST `/api/globals/{slug}` — Update Global (Payload usa `POST`).

### 5. Custom Endpoints

- **R30** `endpoints` a nivel de config — no existe. **Pendiente.**
- **R31** `endpoints` en colecciones — no existe. **Pendiente.**
- **R32** `endpoints` en globals — no existe. **Pendiente.**
- **R33** Helpers (`addDataAndFileToRequest`, `addLocalesToRequestFromData`, `headersWithCors`) — no existen. **Pendiente.**

### 6. Method Override para GET

- **R34** Cabecera `X-Payload-HTTP-Method-Override: GET` — no se procesa. Todas las peticiones POST se tratan como create. **Pendiente.**

### 7. Formato de errores

- **R35** Todo error REST responde con la envoltura de Payload `{ "errors": [{ "message": string }] }` (parity con `formatErrors`). No se usa `{ "error": string }`. Centralizado en `src/lib/api/errors.ts`.
- **R36** `403` (access denegado) → `You are not allowed to perform this action.`; `404` (recurso inexistente o no visible por constraint) → `The requested resource was not found.`. Los mensajes de validación/negocio conservan su texto.

## Criterios de aceptación (Definition of Done)

- [x] R1–R8: CRUD JSON de colecciones.
- [x] R37–R39: multipart, rechazo de archivo en colección normal y serving protegido; cobertura HTTP inicial en `../upload/tasks.md` y `pnpm test:uploads:http`.
- [x] R9–R16: `depth`, `limit`, `page`, `offset`, `sort`, `where`, `select`, `populate`.
- [x] R17–R19: `locale`, `fallback-locale` (requieren i18n), `joins` (tipo `join` implementado).
- [ ] R20–R27: Auth (requiere config `auth`, campo `password`, JWT).
- [x] R28–R29: Globals.
- [ ] R30–R33: Custom endpoints (requiere `endpoints` en config + router con `req.routeParams`).
- [ ] R34: Method override.
- [x] R35–R36: envoltura de error `{ errors: [{ message }] }` y mensajes canónicos.

## Desviaciones globales del contrato

- **Formas de respuesta:** colecciones alineadas con Payload (`{ message, doc }` en create/update, doc en delete). Globals responden con el doc directo, como espera Payload.
- **IDs y fechas:** Payload usa `id` ObjectId y `createdAt`/`updatedAt` camelCase; FlexiCMS usa `id` string (UUID) y `createdAt`/`updatedAt` camelCase.
- `offset` y el tope `MAX_LIMIT` son extensiones/protecciones propias.