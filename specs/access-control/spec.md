# Spec Access Control — FlexiCMS

- **Referencia:** `docs/acess-control/` (Payload): `overview.md`, `collections.md`, `globals.md`, `fields.md`.
- **Nomenclatura:** los docs de `docs/acess-control` son referencia de Payload, no implementación literal. En FlexiCMS **no existe** una instancia llamada `payload`: la instancia/contexto global se llama `flexicms` (`req.flexicms` desde hooks/access, `getFlexicms()` para importarla en cualquier lugar, `flexicms.find/sendEmail/…`). `overrideAccess` sí se conserva como nombre de opción (parity con Payload). Este spec no la implementa (ver Local API), pero fija el nombre para el futuro.
- **Ámbito:** Capa de Access Control completa: contrato `access` en `Collection`/`Global`/`CollectionField`, default access fiel a Payload (`Boolean(user)`), enforcement en el CRUD REST (`/api/*`), globals, y los privilegios auth-only (`admin`, `unlock`). **Enforcement solo server-side**; la reflexión de permisos para el Admin (Payload Access Operation) y los reflejos visuales en el Admin quedan fuera (seguimiento).
- **Depende de:** `specs/authentication` (auth ya plumb-ea `locals.user`/`locals.strategy`) y `specs/queries/*` (`Where`, `resolveNestedWhere`, `buildSearchWhere`).
- **Desbloquea:** `specs/local-api` (próximo: `req.flexicms`-like, `getFlexicms`-like y `flexicms.sendEmail` reutilizarán este access).
- **Última actualización:** 2026-09-19

## Requisitos

### 1. Contrato de tipos — `access` en config (A)

- **A1** Tipos nuevos en `src/lib/flexi/types.ts`:
  - `AccessReturn = boolean | Where` (el `Where` de `src/lib/db/types.ts`), con soporte `Promise`.
  - `AccessRequest = { user: Record<string, unknown> | null; collection: Collection | Global; config: FlexiCmsConfig }`.
  - `CollectionAccess = { create?, read?, update?, delete?, admin?, unlock? }` — `AccessFunction = (args) => AccessReturn`.
  - `GlobalAccess = { read?, update? }`.
  - `FieldAccess = { create?, read?, update? }`.
- **A2** Propiedades añadidas: `Collection.access?: CollectionAccess`, `Global.access?: GlobalAccess`, `CollectionField.access?: FieldAccess`.
- **A3** Argumentos por operación (fiel a Payload, restringido a lo que FlexiCMS usa):
  - `create` (colección/global): `{ req, data }`.
  - `read` (colección): `{ req, id? }`; global: `{ req }`.
  - `update` (colección): `{ req, id?, data? }`; global: `{ req, data }`.
  - `delete` (colección): `{ req, id?, data? }`.
  - Field `create`/`update`: `{ req, id?, data, siblingData }`. Field `read`: `{ req, id, doc, siblingData }`.
  - `siblingData` = datos del contexto padre del campo (los hermanos directos del campo; en campos de nivel raíz equivale al propio doc, igual que en Payload). El modelo de campos vigente es plano, pero no es restricción de diseño: `group`/`array`/`blocks` están previstos (ver A6).
- **A4** `req.user` = usuario ya resuelto por auth (`locals.user`, ver `src/middleware.ts:105` y `src/lib/auth/strategies.ts`), con los campos internos eliminados. `req.collection`/`req.config` permiten contexto auxiliar. No hay `req.locale` ni `req.flexicms` todavía — quedan para el spec de Local API (desviación, ver abajo).
- **A5** Los `access` de auth-op no aplican CRUD: `login`, `logout`, `me`, `refresh-token`, `verify/[token]`, `forgot-password`, `reset-password` y `admin/preferences` **no** se evalúan contra `create/read/update/delete`. Solo `unlock` y `admin` consultan sus access propios (F).
- **A6** Contrato forward para campos anidados (futuro): `siblingData` será siempre el objeto contenedor directo del campo (`siblingData === data` en top-level); `read` recibirá además el `doc` completo. La resolución recursiva por path (campos dentro de `group`/`array`/`blocks`) queda **bloqueada por** esos field types (specs per-field pendientes, ver `../fields/common`); la recursión no altera este contrato.

### 2. Default Access (B)

- **B1** **Colecciones y globals**: si no definen `access.<op>`, el access de esa operación es el default Payload:
  `({ req: { user } }) => Boolean(user)` — con auth ⇒ operación restringida a usuarios logueados.
- **B2** **Campos**: si no definen `access`, default `true` (la puerta de colección ya protege).
- **B3** `admin` y `unlock`: default `Boolean(user)`.
- **B4** Consecuencia de B1: en la config actual (`flexicms.config.ts`, sin `access`) **todo el CRUD pasaría a requerir login** (breaking de comportamiento). La implementación debe actualizar la config de demo para preservar el sitio público: mínimo `read: () => true` en `posts`, `pages`, `products`, `product_categories`, `media`; writes quedan protegidos por defecto. `users` (auth) se mantiene default.

### 3. Enforcement — Colecciones (C)

- **C1** `create` (`POST /api/{col}`): evalúa `access.create` con `{ req, data }` (data ya parseada y casteada). Si `false`/`Where` → `403` (no matcheable: no hay doc). `Where` en create se interpreta como deny (como Payload: no aplica constraints en create).
- **C2** `read` (`GET /api/{col}` list+count, `GET /api/{col}/count`, `GET /api/{col}/{id}`):
  - Constraint `Where` → se **AND-mergea** con el `where` del request (después de `resolveNestedWhere` o antes, ver G3).
  - `false` → `403 Forbidden` (list, count y `findByID`) con la envoltura de Payload (ver §8). No se devuelve lista vacía.
  - Si el `Where` no matchea en `findByID` (o el doc no existe) → `404 Not found` (ver §8).
  - `true` → sin cambios (comportamiento actual).
- **C3** `update` (`PATCH /api/{col}` bulk y `PATCH /api/{col}/{id}`): evalúa `access.update` con `{ req, id?, data }`.
  - Constraint `Where` → AND-mergeado en el `where` del bulk; en per-id, si el doc no cumple → `404`.
  - `false` → `403 Forbidden` (bulk y per-id).
- **C4** `delete` (`DELETE /api/{col}` bulk y `/api/{col}/{id}`): análogo a C3 sobre `access.delete`.
- **C5** `duplicate` (`POST /api/{col}/{id}/duplicate`): requiere `read` (con `id`) **y** `create` (con data) sobre el doc origen; si cualquiera devuelve `false` → `403 Forbidden`; si el `read` con constraint no matchea → `404`.
- **C6** La evaluación es **antes** de tocar la BD (crear/leer/actualizar/borrar). Las constraints se aplican en el `where` de la consulta, de modo que documentos no permitidos son invisibles/no matchean (nunca se "filtran tras leer": se leen solo los permitidos).

### 4. Enforcement — Globals (D)

- **D1** `read` (`GET /api/globals/{global}`): `false` → `403 Forbidden`; `Where` → se AND-mergea con `{ id: { equals: slug } }` y si no hay doc → `404`.
- **D2** `update` (`POST /api/globals/{global}`): `false` → `403 Forbidden`.

### 5. Enforcement — Campos (E)

- **E1** Field `read`: se evalúa **después** de leer el doc y antes de responder. `false` → la propiedad se omite del doc resultante (idéntico efecto que `hidden` en `stripHiddenFields`, `src/lib/auth/fields.ts:248`; se reutiliza esa pipeline, que pasa a aceptar el resultado del access).
- **E2** Field `create`: `false` → el valor enviado se **descarta silenciosamente** antes de `buildRecord`/`prepareAuthWriteData` (como `writeProtected`). No es error.
- **E3** Field `update`: `false` → el valor enviado se **descarta silenciosamente** en `buildPatch` (no es error; el valor persistido no cambia).
- **E4** Relación con `hidden`/`writeProtected` existentes: el campo se considera restringido si `hidden`/`writeProtected` **o** `access` lo deniega; se conserva el comportamiento actual.

### 6. Auth ops y Admin (F)

- **F1** `unlock` (`POST /api/{col}/unlock`): `unlockOperation` consulta `access.unlock` con `{ req }` del usuario actual; deny → `403`. (Cumple lo diferido en `specs/authentication/spec.md` D3.)
- **F2** `admin`: `access.admin` de la colección admin (`admin.user` o la primera con auth) decide el acceso a `/admin/*`. Evaluado en `src/middleware.ts` tras el login gate. Default `Boolean(user)` → sin cambio para configs sin `access`.
- **F3** El Admin (páginas SSR y `admin/preferences`) **no** se evalúa contra el access CRUD: lee BD directo. Brecha documentada (coincide con `specs/admin/auth/spec.md:91`); la reflexión de permisos (`/api/access`) queda como seguimiento.

### 7. Infraestructura común (G)

- **G1** Nuevo módulo `src/lib/access/` con:
  - `resolveAccess({ owner: Collection | Global | CollectionField, operation, req, id?, data?, doc? })` → `AccessResolution = true | false | Where` (aplica default si falta la fn; normaliza `AccessReturn`).
  - Helpers HTTP centralizados en `src/lib/api/errors.ts`: `errorResponse`/`jsonError` (envoltura Payload), `forbiddenResponse()` (`403`), `notFoundResponse()` (`404`).
  - `mergeWhere(a: Where, b: Where)` → `{ and: [a, b] }`.
- **G2** `req` del access debe ser el **mismo** contexto para CRUD, access y futuro Local API: se construye desde `locals.user` + `getCollection`/`getGlobal` + `flexicmsConfig`. Sin instancia `payload` global todavía.
- **G3** Las constraints `Where` de access pasan por `resolveNestedWhere` igual que las del request (soporta relaciones); se resuelven **una vez** tras fusionar.
- **G4** Middleware: `resolveRequestUser` hoy devuelve `user: null` para colecciones sin auth (`strategies.ts:50`). Para que `req.user` exista en access de colecciones públicas, `/api/*` intentará resolver el usuario contra la colección admin (si existe) cuando la colección destino no tenga auth. Coste: una resolución de token por request solo en colecciones sin auth y con `access` presente (o siempre, si el coste es aceptable — se decide en implementación).

### 8. Formato de errores (parity Payload)

- **H1** Todo error de la REST API se serializa con la envoltura de Payload: `{ "errors": [{ "message": string }] }` (una entrada por error). Se centraliza en `src/lib/api/errors.ts` (`errorResponse`, `jsonError`, `forbiddenResponse`, `notFoundResponse`); sustituye el antiguo `{ "error": string }`.
- **H2** Mensajes canónicos: `403` → `You are not allowed to perform this action.`; `404` → `The requested resource was not found.`; resto (validación, negocio) conserva su mensaje. Los denies de access usan siempre el texto canónico de `403`.
- **H3** Los clientes (Admin Svelte) leen `data.errors?.[0]?.message` con fallback a `data.error`.

## Criterios de aceptación (Definition of Done)

- [x] A1–A5: tipos de access + propiedades en `Collection`/`Global`/`CollectionField`; exención de auth-op.
- [x] B1–B4: default `Boolean(user)` en colecciones/globals, `true` en campos, `admin`/`unlock` default; config demo actualizada para preservar sitio público.
- [x] C1–C6: create 403, read con constraint/false, update/delete bulk y per-id, duplicate (read+create).
- [x] D1–D2: globals read/update.
- [x] E1–E4: campos omitidos en read; descartados en create/update.
- [x] F1–F3: `unlock` con access; `admin` gate en middleware; Admin sigue sin evaluar (brecha documentada).
- [x] G1–G4: módulo `src/lib/access/`; `req` unificado; where resuelto una vez; user resuelto en colecciones sin auth.
- [x] H1–H3: errores REST con envoltura `{ errors: [{ message }] }`; mensajes canónicos de `403`/`404`; clientes adaptados.
- [x] `pnpm typecheck` y `pnpm build` en verde; smoke tests de los escenarios del DoD.

## Fuera de alcance

- Access Operation endpoint (`POST /api/access` / reflexión de permisos para el Admin) — seguimiento (admin spec).
- Reflejos visuales del Admin (ocultar/readOnly colecciones y campos según access) — seguimiento.
- Local API (`flexicms`/`getFlexicms`, `flexicms.sendEmail`) — próximo spec; este access será su puerta por defecto (`overrideAccess`).
- Access por campos anidados (`group`/`array`/`blocks`) — no fuera de producto, sino **bloqueado por** esos field types (A6); el contrato de `siblingData` queda definido ya.
- Versions/`readVersions`, trash/soft-delete, locale (`req.locale`), GraphQL.
- Hooks (`beforeChange`/`afterChange`) que en Payload conviven con access.

## Desviaciones del contrato (Payload)

- **Default en colecciones sin auth**: Payload aplica `Boolean(user)` de forma global; FlexiCMS hace lo mismo, pero como auth solo existe en la colección admin, el user de requests sin token es `null` → default = deny. Se documenta y se ofrece mitigación de demo (B4). Igual que Payload, el ejemplo típico de docs (`read: () => true`) es la vía para abrir colecciones públicas.
- **`req` reducido**: Payload expone `req.payload`, `req.locale`, etc. FlexiCMS expone solo `{ user, collection, config }` + datos de operación; `req.flexicms` se añadirá con la Local API (contexto `AuthStrategyContext.flexicms` ya lo anticipa en `types.ts:63`).
- **Access Operation / Admin UI**: diferidos (Payload los incluye en el mismo subsistema).
- **`Where` en `create` y en `update` de globales**: se trata como deny (Payload no los aplica como constraint en esas operaciones). En `read` de globales sí se aplica como constraint.
- **Envoltura de error**: Payload incluye `field`/`name` en errores de validación (`formatErrors`); FlexiCMS de momento solo emite `message` (se ampliará con la validación).
- No hay `req.locale` sin i18n.

## Compatibilidad

- `flexicms.config.ts` necesita acceso público a colecciones de demo (B4). Sin eso, la implementación deja todo login-required por defecto — comportamiento nuevo para `posts`, `media`, `pages`, `products`, `product_categories` y el global `site_settings`.
- El `users` (auth) mantiene secure-by-default; crear el **primer** admin requiere o bien `access.create: () => true` puntual en config/seed, o un script de bootstrap (lo mismo que Payload recomienda).