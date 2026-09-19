# Spec Form de Colección (create / edit) — FlexiCMS

- **Referencia:** Create/Edit View de Payload Admin (concepto; formularios guiados por la definición de campos de la colección, con acciones de guardar/eliminar/duplicar).
- **Ámbito:** reemplazar el formulario de create genérico (solo `title`) de `CollectionView.svelte` por vistas de formulario guiadas por los campos de la colección: **create** (`/admin/c/{slug}/create`), **edit / delete / duplicate** (`/admin/c/{slug}/{id}`). Los endpoints ya existen en la REST API (`POST/PATCH/DELETE /api/{col}[…]`, `POST /api/{col}/{id}/duplicate`); esta spec solo los consume desde el Admin, respetando el field access (V1).
- **Última actualización:** 2026-09-18
- **Dependencias:** `src/components/admin/CollectionView.svelte` (listado; hoy embebe el input "Nuevo título"), `src/pages/admin/c/[collection]/[id].astro` (hoy placeholder), field access (spec `../access-control`), envelope de errores `{ errors: [{ message }] }` (spec `../access-control` §H), `hiddenFieldNames`/`writeProtectedFieldNames` (`src/lib/auth/fields.ts`), API existente.

## Contexto

- `CollectionView.svelte:268-280` y `:492-493` hardcodean un input "Nuevo título" que hace `POST { title, slug }` a **cualquier** colección. Es coherente solo para tipos que declaran `title`+`slug` (posts, pages, products, product_categories); para `users` y `media` no crea documentos útiles, y no cubre los campos `required` ni el resto de tipos.
- `/admin/c/{collection}/[id].astro` es un placeholder ("La edición aún no está implementada"); el enlace del primer campo del listado apunta ahí (R6 de `../collection-list`).
- El stack ya provee todo del lado servidor:
  - `POST /api/{col}` → `201 { message, doc }` (con `verify`, crea `_verified=false` + `_verificationToken` y envía email).
  - `PATCH /api/{col}/{id}` → `{ message, doc }`; `DELETE /api/{col}/{id}` → doc (200); `POST /api/{col}/{id}/duplicate` → `201 { message, doc }`.
  - Field access: `filterFieldsByAccess` (create/update) y `stripFieldAccess` (read) ya descartan/omiten campos no permitidos; `resolveAccess({ owner: field, operation, req })` sirve para pintar UX solo lectura.
  - Envelope de errores Payload: `res.errors?.[0]?.message`.

## Requisitos

### F1 — Rutas

- **F1.1** Nueva página **`src/pages/admin/c/[collection]/create.astro`** → ruta `/admin/c/{slug}/create`. Astro prioriza el segmento estático `create` sobre la ruta dinámica `[id]`.
- **F1.2** `src/pages/admin/c/[collection]/[id].astro` deja de ser placeholder y renderiza el formulario de edición cargando el documento por SSR (`getDb().get`), quedando el "No encontrado" solo para docs inexistentes o `read` de colección/`field` denegado.
- **F1.3** `src/pages/admin/c/[collection].astro` (listado) recibe además `canCreate` (colección `access.create !== false` evaluado para el admin, SSR) y lo pasa a `CollectionView` para mostrar/ocultar el botón "Crear".

### F2 — Meta de formulario (SSR)

- **F2.1** Helper **`src/lib/admin/form-meta.ts`** con `buildFormMeta({ collection, user, mode })` (`mode: 'create' | 'edit'`) → `{ fields: FormFieldMeta[] }`, `FormFieldMeta = { name, type, label, required, unique, hasMany, relationTo, writeProtected, allowedCreate, allowedUpdate, allowedRead }`.
- **F2.2** La base de campos son los `collection.fields` top-level **en su orden declarado**, excluyendo `hiddenFieldNames(collection)` (campos `hidden: true` e inyectados por auth).
- **F2.3** Campo sintético **`password`** en colecciones con `auth`:
  - `create` → campo obligatorio (input `type="password"`).
  - `edit` → opcional, placeholder "Dejar vacío para no cambiarla"; vacío = no se envía.
  - El servidor ya lo hashea (`prepareAuthWriteData`); nunca se pinta ni se devuelve.
- **F2.4** Flags de access por campo vía `resolveAccess({ owner: field, operation, req })` con el `user` del admin (`buildAccessRequest(collection, Astro.locals.user, flexicmsConfig)`). V1: un campo es editable/visible si la operación resuelve estrictamente `true` (ver Desviaciones).
- **F2.5** `writeProtectedFieldNames` se combina con `allowedCreate/allowedUpdate` para marcar campos solo lectura en la UX.

### F3 — Componente `DocForm.svelte`

- **F3.1** Nuevo `src/components/admin/DocForm.svelte` (island `client:load`), props: `slug`, `label`, `mode`, `fields: FormFieldMeta[]`, `initial?` (doc para edit), `isAuth` (bool), `verifyEnabled` (bool), `canDelete`, `canDuplicate`.
- **F3.2** Render por tipo (patrón de `GlobalView.svelte:148-176`):
  - `text`/`slug`/`image` → `<input type="text">`; `textarea` → `<textarea>`; `boolean` → `<input type="checkbox">`; `number` → `<input type="number">`; `datetime` → `<input type="datetime-local">` (serializar a ISO al enviar).
  - `relation` → V1: input de texto con el/los `id`; `hasMany` → separados por coma (igual que GlobalView).
  - `password` (F2.3) → `<input type="password">`.
- **F3.3** Campos con `allowedCreate`/`allowedUpdate === false` → **omitidos** en create / **disabled + label "solo lectura"** en edit. `writeProtected` → disabled en edit.
- **F3.4** El `required` de cada campo marca `required` en el input; las validaciones reales las hace el servidor (errores `{ errors: [...] }`).

### F4 — Acciones

- **F4.1** **Create**: `POST /api/{slug}` con el body serializado; éxito → navigate al edit del nuevo doc (`/admin/c/{slug}/{id}`) y mensaje de éxito. En colecciones `auth.verify` activo, mensaje "usuario creado — pendiente de verificación de email".
- **F4.2** **Save (edit)**: `PATCH /api/{slug}/{id}`; éxito → mensaje + refresco del `initial` con el `doc` devuelto.
- **F4.3** **Delete**: botón con `confirm()` → `DELETE /api/{slug}/{id}` → vuelve al listado con mensaje.
- **F4.4** **Duplicate**: botón → `POST /api/{slug}/{id}/duplicate` → navigate al edit del nuevo doc.
- **F4.5** Errores con el envelope: `data.errors?.[0]?.message ?? data?.error ?? "HTTP {status}"` (mismos clientes que CollectionView). `403` de access → mensaje del servidor sin romper la vista.
- **F4.6** Botones Delete/Duplicate solo se renderizan si `canDelete`/`canDuplicate` (access de colección, evaluado SSR).

### F5 — Field access (V1, server-first)

- **F5.1** El formulario es solo UX: la seguridad real la aplica el servidor (`filterFieldsByAccess` en create/update, `stripFieldAccess` en read). Nunca se confía en el cliente.
- **F5.2** En la página de edit, si la colección o algún campo pasado por el `read` está restringido, la vista aplica los mismos criterios del API: doc no visible → "No encontrado".
- **F5.3** Se documenta la brecha de parity: Payload permite field access que devuelvan `Where`; FlexiCMS V1 trata cualquier resultado distinto de `true` como restringido en la UX (el servidor ya aplica su semántica completa).

### F6 — Listado

- **F6.1** `CollectionView.svelte`: eliminar el input "Nuevo título" y su handler (`createOne`), sustituyéndolo por un botón "Crear" que enlaza a `/admin/c/{slug}/create` (oculto si `canCreate === false`).
- **F6.2** Sin cambios en el resto del listado (columnas, paginación, delete batch, duplicate existentes).

### F7 — Estilos y responsive

- **F7.1** CSS con variables `--admin-*`; formulario en grid (análogo a `.admin-global-form`), ancho máximo razonable, acciones alineadas (Guardar / Eliminar / Duplicar).

### F8 — Feedback de `verify` y auth

- **F8.1** En colecciones `auth.verify`, el documento creation muestra aviso de verificación pendiente.
- **F8.2** La edición de un `users` no toca `_verified`/`_verificationToken` (campos write-protected del servidor).

## Criterios de aceptación (Definition of Done)

- [ ] F1: rutas `create` y `[id]` funcionales; listado con botón "Crear" y sin el input "Nuevo título".
- [ ] F2: `buildFormMeta` genera la meta por campo (incl. `password` sintético en auth) y flags de access del admin.
- [ ] F3: `DocForm.svelte` renderiza cada tipo de campo; campos restringidos omitidos/disabled según V1.
- [ ] F4: create/edit/delete/duplicate funcionales con `{ errors }` mapeado; botones condicionados a permisos.
- [ ] F5: server-first respetado (sin regresión en `filterFieldsByAccess`/`stripFieldAccess`).
- [ ] F6: sin regresión en el listado existente.
- [ ] F7: estilos coherentes.
- [ ] F8: creado con `verify` queda pendiente de verificación (flujo comprobado: `POST /api/{col}/verify/{token}` marca `_verified=true`).
- [ ] `pnpm typecheck` y `pnpm build` en verde; smoke tests de las acciones y del flujo verify; suite `access-control-test.ts` sin regresión.

## Fuera de alcance

- **Pickers de relación** (Select autocompletado): V1 son inputs de id(s), igual que GlobalView; mejora posterior.
- Formulario de **globals** — ya tiene form propio (`GlobalView.svelte`), sin cambios.
- Validación de campos rica (regex, format, min/max, condiciones) — solo `required`; el servidor responde errores.
- Field access con `Where` por campo; fields anidados (`group`/`array`/`blocks`); language/locale; versión.
- Permitir sobrescribir campos al **duplicar** desde la UI.
- Paginación de relaciones y búsqueda en el form.

## Desviaciones del contrato

- Ruta create bajo `/admin/c/{slug}/create` (Payload usa `/admin/collections/{slug}/create`); el shell del Admin FlexiCMS organiza bajo `/admin/c/…`.
- V1 trata `resolveAccess` de campo distinto de `true` como restringido en UX (sin soporte de `Where` por campo en el form).
- Las relaciones se editan con IDs crudos (input de texto), no con un picker.
- El mail de `verify` no se puede previsualizar desde el Admin; el aviso se limita al mensaje de éxito.