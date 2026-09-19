# Plan Form de Colección (create / edit) — FlexiCMS

Análisis de la implementación actual frente al contrato (`spec.md`) y enfoque para completar las brechas.

- **Última actualización:** 2026-09-18
- **Estado:** sin empezar (el input "Nuevo título" sigue en `CollectionView.svelte`; `[id].astro` es placeholder).

## Estado actual (implementado)

- `CollectionView.svelte` (island `client:load` en `src/pages/admin/c/[collection].astro`):
  - `createOne()` (líneas ~268-280) hace `POST /api/{slug}` con `{ title, slug: title.toLowerCase().replace(/\s+/g, '-') }` desde un único input "Nuevo título" (líneas ~492-493). Genérico para toda colección; incoherente para `users`/`media`.
- `src/pages/admin/c/[collection]/[id].astro` es un placeholder sin form ("La edición aún no está implementada").
- API reutilizable (sin cambios necesarios):
  - `POST /api/{col}` → `201 { message, doc }`; aplica `filterFieldsByAccess` y `prepareAuthWriteData` (hashea password; con `verify`, crea `_verified=false` + `_verificationToken` y envía email).
  - `PATCH /api/{col}/{id}` → `{ message, doc }`; `DELETE /api/{col}/{id}` → doc (200).
  - `POST /api/{col}/{id}/duplicate` → `201 { message, doc }`.
  - `POST /api/{col}/verify/{token}` → marca `_verified=true`.
- Field access listo: `resolveAccess` (colección y campo, `src/lib/access`), `filterFieldsByAccess`/`stripFieldAccess`, `buildAccessRequest`.
- Utilidades existentes: `hiddenFieldNames`/`writeProtectedFieldNames` (`src/lib/auth/fields.ts:230/241`), `getCollection`/`getDb`, envelope `{ errors }` (`src/lib/api/errors.ts`).
- Tipos de campo: `text | textarea | slug | image | boolean | number | datetime | relation` (`src/lib/flexi/types.ts:44-52`); `globals` ya tienen form propio (`GlobalView.svelte`).

## Brechas frente al contrato

| # | Brecha | Requisito | Impacto |
| --- | --- | --- | --- |
| G1 | No existe ruta create (`/admin/c/{slug}/create`) ni vista `DocForm` | F1/F3/F4 | Crear solo con el input `title`; users/media no se pueden crear desde el Admin |
| G2 | `[id].astro` placeholder; sin edit ni delete/duplicate desde UI | F1/F4 | No se pueden editar documentos |
| G3 | No hay meta por campo (access, required, writeProtected, password sintético) | F2 | El form no puede saber qué mostrar/deshabilitar |
| G4 | Input "Nuevo título" hardcodeado en `CollectionView` | F6 | Interfaz incoherente entre colecciones |
| G5 | Sin respeto al field access en la UX del form | F5 | Campos prohibidos aparecerían editables (el servidor ya los descarta) |
| G6 | Sin botón "Crear" condicionado a `access.create` | F6 | Se ofrecería crear sin permiso (403) |

## Enfoque de implementación (futuro)

- **G2**: `buildFormMeta({ collection, user, mode })` en `src/lib/admin/form-meta.ts` → por campo: meta + `allowedCreate/allowedUpdate/allowedRead` (vía `resolveAccess({ owner: field, operation, req })`) + `writeProtected`; excluye `hiddenFieldNames`; inyecta `password` sintético en colecciones `auth` (create obligatorio, edit opcional/vacío=sin cambio).
- **G1/G3**: `create.astro` y `[id].astro` calculan la meta por SSR y montan `DocForm.svelte` (`client:load`):
  - `create.astro` → `mode='create'`, `initial` vacío.
  - `[id].astro` → `getDb().get` + `read` de colección/campos; doc no visible → "No encontrado".
- **G4**: `DocForm.svelte` render por tipo de campo (patrón `GlobalView.svelte`), disabled en campos restringidos/writeProtected; submit create→POST, save→PATCH; bots Delete (confirm) y Duplicate navegan; errores con `data.errors?.[0]?.message`.
- **G6**: `CollectionView.svelte` → eliminar input + handler, botón "Crear" →`/admin/c/{slug}/create`, prop `canCreate` (SSR) para ocultarlo si `access.create !== true`.
- **F8**: en auth con `verify`, mensaje de éxito "pendiente de verificación"; flujo verificado de extremo a extremo en el smoke test.

## Orden sugerido

1. `buildFormMeta` + tipos `FormFieldMeta` (F2).
2. Páginas `create.astro` y `[id].astro` SSR (F1) + `DocForm.svelte` create/update (F3/F4).
3. Delete + Duplicate en el form (F4).
4. Refactor de `CollectionView` (quitar input, botón Crear, `canCreate`) (F6).
5. Estilos (F7) y verificación: typecheck/build/smoke + suite access sin regresión.

## Riesgos

- **Colisión de rutas Astro**: `create.astro` (estático) debe vencer a `[id].astro` (dinámico). Verificar que `POST /admin/c/posts/create` no se resuelva como `[id]='create'`; en ese caso hacer el cheque de id en la página.
- **Password en edit**: enviada vacía alteraría el hash → no enviar el campo si queda vacío.
- **datetime**: conversión `datetime-local` ↔ ISO (zonas) — documentar y usar el mismo criterio que `GlobalView`.
- **Field access con `Where`**: V1 lo trata como restringido en UX; el servidor aplica su semántica real (sin regresión).
- **Relaciones**: IDs crudos en texto; validar el mensaje de error del servidor (400 de `findInvalidRelations`) se muestra bien.
- **`verify`**: al crear users desde el Admin el usuario queda `_verified=false`; el flujo de verificación se comprueba leyendo `_verificationToken` de BD o del dev-log (sin enviar email real si no se quiere).