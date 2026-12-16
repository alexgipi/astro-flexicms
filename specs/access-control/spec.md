# Spec Access Control — FlexiCMS

- **Referencia:** `docs/access-control/` (Payload): `overview.md`, `collections.md`, `globals.md`, `fields.md`.
- **Nomenclatura:** los docs de `docs/access-control` son referencia de Payload, no implementación literal. En FlexiCMS **no existe** una instancia llamada `payload`: la instancia/contexto global se llama `flexicms` (`req.flexicms` desde hooks/access, `getFlexicms()` para importarla en cualquier lugar, `flexicms.find/sendEmail/…`). `overrideAccess` sí se conserva como nombre de opción (parity con Payload). Este spec no la implementa (ver Local API), pero fija el nombre para el futuro.
- **Ámbito:** Capa de Access Control completa: contrato `access` en `Collection`/`Global`/`CollectionField`, default access fiel a Payload (`Boolean(user)`), enforcement en el CRUD REST (`/api/*`), globals, field access **recursivo** (`group`/`array`/`blocks`/layouts) y los privilegios auth-only (`admin`, `unlock`). **Enforcement server-side y reflejo en los formularios del Admin**. La reflexión global de permisos (Access Operation, `GET/POST /api/access`) quedó cerrada el 2026-12-16 por `../local-api/spec.md` L23; el consumo client-side del mapa en el Admin sigue como seguimiento.
- **Depende de:** `specs/authentication` (auth ya plumb-ea `locals.user`/`locals.strategy`) y `specs/queries/*` (`Where`, `resolveNestedWhere`, `buildSearchWhere`).
- **Desbloquea:** `specs/local-api` (próximo: `req.flexicms`-like, `getFlexicms`-like y `flexicms.sendEmail` reutilizarán este access).
- **Última actualización:** 2026-12-16

## Requisitos

### 1. Contrato de tipos — `access` en config (A)

- **A1** Tipos nuevos en `src/lib/flexi/types.ts`:
  - `AccessReturn = boolean | Where` (el `Where` de `packages/db/src/types.ts`), con soporte `Promise`.
  - `AccessRequest = { user: Record<string, unknown> | null; collection: Collection | Global; config: FlexiCmsConfig }`.
  - `CollectionAccess = { create?, read?, update?, delete?, admin?, unlock? }` — `AccessFunction = (args) => AccessReturn`.
  - `GlobalAccess = { read?, update? }`.
  - `FieldAccess = { create?, read?, update? }`.
- `readVersions` para Collection/Global es extensión del subsistema Versions en `../versions/spec.md` V3.3; está tipado/validado y aplicado en `src/lib/versions/operations.ts`, pero no pertenece al DoD CRUD de esta spec.
- **A2** Propiedades añadidas: `Collection.access?: CollectionAccess`, `Global.access?: GlobalAccess`, `CollectionField.access?: FieldAccess`.
- **A3** Argumentos por operación (fiel a Payload, restringido a lo que FlexiCMS usa):
  - `create` (colección/global): `{ req, data }`.
  - `read` (colección): `{ req, id? }`; global: `{ req }`.
  - `update` (colección): `{ req, id?, data? }`; global: `{ req, data }`.
  - `delete` (colección): `{ req, id?, data? }`.
  - Field `create`/`update`: `{ req, id?, data, siblingData }`. Field `read`: `{ req, id, doc, siblingData }`.
  - `siblingData` = datos del contexto padre del campo (los hermanos directos del campo; en campos de nivel raíz equivale al propio doc, igual que en Payload). Es el **contenedor directo** en cada nivel: el valor del `group`, la fila del `array`, el item del bloque.
- **A4** `req.user` = usuario ya resuelto por auth (`locals.user`, ver `src/middleware.ts:105` y `src/lib/auth/strategies.ts`), con los campos internos eliminados. `req.collection`/`req.config` permiten contexto auxiliar. No hay `req.locale` ni `req.flexicms` todavía — quedan para el spec de Local API (desviación, ver abajo).
- **A5** Los `access` de auth-op no aplican CRUD: `login`, `logout`, `me`, `refresh-token`, `verify/[token]`, `forgot-password`, `reset-password` y `admin/preferences` **no** se evalúan contra `create/read/update/delete`. Solo `unlock` y `admin` consultan sus access propios (F).
- **A6** Contrato forward para campos anidados: `siblingData` es siempre el objeto contenedor directo del campo (`siblingData === data` en top-level); `read` recibe además el `doc` completo, y `create`/`update` el `data` completo. La resolución es **recursiva** a cualquier profundidad: los hijos de `group`/`array`/`blocks` (y de `row`/`collapsible`/tabs) evalúan su propio `access` con el `siblingData` de su nivel. Contenedores de presentación (`row`, `collapsible`, tabs sin `name`) son transparentes: sus hijos comparten contenedor y no añaden nivel. Un tab con `name` se comporta como un `group`. Un contenedor denegado corta su subárbol.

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
- **E5** **Recursión (A6)**: E1–E3 aplican a cualquier profundidad, no solo al nivel raíz. El enforcement recorre el árbol de campos **junto con los datos**, así que el `siblingData` de cada nivel es el real y la decisión es **por fila**: si el access de un hijo de `array` depende de `siblingData`, solo se omiten/descartan los valores de las filas que lo deniegan, no los de todas. Un contenedor (`group`/`array`/`blocks`/tab con `name`) denegado se omite/descarta entero, sin evaluar sus hijos.
- **E6** El prune es **no mutante**: se clona solo la cadena de ascendientes afectada y se conserva la referencia original cuando nada cambió; los docs sin field access ([[#G5]]) salen intactos.
- **E7** El `afterRead` de un campo denegado **no se ejecuta**. Como el set de exclusión se indexa por path **sin índices** (`address.secret`, `rows.ssn`), un denial anidado no colisiona con un homónimo de otra rama, y un denial en una fila de un `array` desactiva el hook en todas las filas del path (conservador: preferible a ejecutar un hook sobre datos que el usuario no puede leer).
- **E8** El Admin (E1–E3) refleja el mismo access: `buildFormMeta` evalúa los flags `allowedRead`/`allowedCreate`/`allowedUpdate` en todos los niveles, y cada editor anidado (`GroupEditor`, `ArrayEditor`, `BlockEditor`, `RowField`, `CollapsibleField`, `TabsField`, `GlobalView`) oculta o deshabilita según esos flags. El listado de la colección aplica `stripFieldAccess` a las filas y excluye del conjunto de columnas los campos denegados en read.

### 6. Auth ops y Admin (F)

- **F1** `unlock` (`POST /api/{col}/unlock`): `unlockOperation` consulta `access.unlock` con `{ req }` del usuario actual; deny → `403`. (Cumple lo diferido en `specs/authentication/spec.md` D3.)
- **F2** `admin`: `access.admin` de la colección admin (`admin.user` o la primera con auth) decide el acceso a `/admin/*`. Evaluado en `src/middleware.ts` tras el login gate. Default `Boolean(user)` → sin cambio para configs sin `access`.
- **F3** El Admin aplica field access a los formularios (E8) y al listado. El gate CRUD de la colección: las páginas SSR del Admin consultan `access.read` vía la Local API con `overrideAccess: false`; las colecciones con `read === false` se ocultan del sidebar y del Dashboard, y su listado muestra la pantalla localizada de "Not found" (sin datos).
- **F4** Access Operation (`GET`/`POST /api/access`, cerrado 2026-12-16): ejecuta las mismas access fns sin documento y devuelve `{ canAccessAdmin, collections, globals }` con `{ permission, where? }` por operación. Se apoya en `computePermissions` (`../local-api/spec.md` L23); `Where` se refleja como política y no se ejecuta contra documentos. Evidencia: `test/core/unit/auth-permissions.unit.spec.ts`, `test/astro/integration/access-operation.int.spec.ts`.

### 7. Infraestructura común (G)

- **G1** Nuevo módulo `src/lib/access/` con:
  - `resolveAccess({ owner: Collection | Global | CollectionField, operation, req, id?, data?, doc? })` → `AccessResolution = true | false | Where` (aplica default si falta la fn; normaliza `AccessReturn`).
  - Helpers HTTP centralizados en `src/lib/api/errors.ts`: `errorResponse`/`jsonError` (envoltura Payload), `forbiddenResponse()` (`403`), `notFoundResponse()` (`404`).
  - `mergeWhere(a: Where, b: Where)` → `{ and: [a, b] }`.
- **G2** `req` del access debe ser el **mismo** contexto para CRUD, access y futuro Local API: se construye desde `locals.user` + `getCollection`/`getGlobal` + `flexicmsConfig`. Sin instancia `payload` global todavía.
- **G3** Las constraints `Where` de access pasan por `resolveNestedWhere` igual que las del request (soporta relaciones); se resuelven **una vez** tras fusionar.
- **G4** Middleware: `resolveRequestUser` hoy devuelve `user: null` para colecciones sin auth (`strategies.ts:50`). Para que `req.user` exista en access de colecciones públicas, `/api/*` intentará resolver el usuario contra la colección admin (si existe) cuando la colección destino no tenga auth. Coste: una resolución de token por request solo en colecciones sin auth y con `access` presente (o siempre, si el coste es aceptable — se decide en implementación).
- **G5** `src/lib/access/fields.ts` expone el field access con tres piezas:
  - `declaresFieldAccess(fields, operation, config)`: comprobación **estática** (no lee valores) de si algún campo del subárbol declara `access[operation]`, cacheada por array de campos + operación. Es el fast-path: si el owner no declara field access, no se clona ni se recorre ningún documento.
  - `pruneContainer(args, ctx)`: recorrido estructural campos+datos que aplica E1–E3 y E5 en profundidad. Devuelve la misma referencia si nada cambió.
  - `deniedFieldPaths(args)`: set de paths **sin índices** de los campos denegados; lo consumen la exclusión de `afterRead` (E7) y `deniedFieldNames` (listado).
  `filterFieldsByAccess` (create/update) y `stripFieldAccess` (read) son las dos entradas públicas.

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
- [x] E5–E8: field access recursivo en `group`/`array`/`blocks`/layouts, decisión por fila, prune no mutante, exclusión de `afterRead` anidado y reflejo en los formularios y el listado del Admin.
- [x] F1–F3: `unlock` con access; `admin` gate en middleware; field access aplicado en el Admin (el gate CRUD de la colección sigue fuera).
- [x] F4: Access Operation `GET`/`POST /api/access` con el mapa de permisos del usuario (`../local-api/` L23, 2026-12-16; `test/core/unit/auth-permissions.unit.spec.ts`, `test/astro/integration/access-operation.int.spec.ts`).
- [x] G1–G5: módulo `src/lib/access/`; `req` unificado; where resuelto una vez; user resuelto en colecciones sin auth; field access con fast-path estático y recorrido estructural.
- [x] H1–H3: errores REST con envoltura `{ errors: [{ message }] }`; mensajes canónicos de `403`/`404`; clientes adaptados.
- [x] `pnpm typecheck` y `pnpm build` en verde; smoke tests de los escenarios del DoD.
- [x] `pnpm test` (agregado offline) en verde, incluidos los checks de field access recursivo de `scripts/access-control-test.ts`.

## Fuera de alcance

- ~~Access Operation endpoint (`POST /api/access` / reflexión de permisos para el Admin) — seguimiento (admin spec).~~ Cerrado el 2026-12-16 por F4 y `../local-api/` L23 (`GET`/`POST /api/access`). Queda como seguimiento solo el consumo client-side del mapa en el Admin.
- Aplicar el `access.update`/`delete` de la **colección** a las filas/acciones del listado del Admin (solo `read` se evalúa ahora vía Local API; `update`/`delete` siguen controlando las acciones del formulario).
- Local API (`flexicms`/`getFlexicms`, `flexicms.sendEmail`) — próximo spec; este access será su puerta por defecto (`overrideAccess`).
- Flags de field access **por fila** en la meta del Admin: en `array`/`blocks` la meta es un esquema único, así que se evalúa sin `siblingData` (caso estático). El access real por fila lo aplica el servidor en cada petición (E5).
- `readVersions` y su enforcement en almacenes/vistas de versiones — delegado a `../versions/spec.md`; trash/soft-delete, locale (`req.locale`), GraphQL.
- Hooks (`beforeChange`/`afterChange`) que en Payload conviven con access.

## Desviaciones del contrato (Payload)

- **Default en colecciones sin auth**: Payload aplica `Boolean(user)` de forma global; FlexiCMS hace lo mismo, pero como auth solo existe en la colección admin, el user de requests sin token es `null` → default = deny. Se documenta y se ofrece mitigación de demo (B4). Igual que Payload, el ejemplo típico de docs (`read: () => true`) es la vía para abrir colecciones públicas.
- **`req` reducido**: Payload expone `req.payload`, `req.locale`, etc.; FlexiCMS expone `{ user, collection, config }` + datos de operación. `req.flexicms` está disponible desde la Local API (F5: `buildAccessRequest`/`buildHookRequest` inyectan la instancia); `req.locale` se rellena desde el body en custom endpoints y el locale de contenido se resuelve en `../configuration/localization/spec.md` R7.
- **Access Operation / Admin UI**: el reflejo de field access en los formularios y el listado del Admin sí está (E8); el Access Operation endpoint (`POST /api/access`) y el gate CRUD de la colección en el listado del Admin siguen diferidos (Payload los incluye en el mismo subsistema).
- **`Where` en `create` y en `update` de globales**: se trata como deny (Payload no los aplica como constraint en esas operaciones). En `read` de globales sí se aplica como constraint.
- **Envoltura de error**: Payload incluye `field`/`name` en errores de validación (`formatErrors`); FlexiCMS de momento solo emite `message` (se ampliará con la validación).
- El `req.locale` de custom endpoints depende de `req.data` y no del idioma de interfaz (`specs/i18n/`); el locale de contenido vive en `../configuration/localization/`.

## Compatibilidad

- `flexicms.config.ts` necesita acceso público a colecciones de demo (B4). Sin eso, la implementación deja todo login-required por defecto — comportamiento nuevo para `posts`, `media`, `pages`, `products`, `product_categories` y el global `site_settings`.
- El `users` (auth) mantiene secure-by-default; crear el **primer** admin requiere o bien `access.create: () => true` puntual en config/seed, o un script de bootstrap (lo mismo que Payload recomienda).
