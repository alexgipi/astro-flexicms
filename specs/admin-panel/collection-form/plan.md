# Plan Form de Colección (create / edit) — FlexiCMS

Análisis de la implementación actual frente al contrato (`spec.md`) y enfoque para completar las brechas.

- **Última actualización:** 2026-12-13
- **Estado:** completado (formularios estándar y auth; verificado contra posts/users/media; acciones secundarias en menú flotante F4.7).

## Estado actual (implementado)

- `buildFormMeta` genera la metadata de campos respetando access, required, campos protegidos y password auth.
- Existen las rutas SSR de create y edit, junto con `DocForm.svelte` para crear, editar, eliminar y duplicar documentos.
- `CollectionView.svelte` usa el botón Crear y ya no contiene el input genérico "Nuevo título".
- El formulario renderiza los tipos soportados y muestra los errores del envelope de la API.
- API reutilizable (sin cambios necesarios):
  - `POST /api/{col}` → `201 { message, doc }`; aplica `filterFieldsByAccess` y `prepareAuthWriteData` (hashea password; con `verify`, crea `_verified=false` + `_verificationToken` y envía email).
  - `PATCH /api/{col}/{id}` → `{ message, doc }`; `DELETE /api/{col}/{id}` → doc (200).
  - `POST /api/{col}/{id}/duplicate` → `201 { message, doc }`.
  - `POST /api/{col}/verify/{token}` → marca `_verified=true`.
- Field access listo: `resolveAccess` (colección y campo, `src/lib/access`), `filterFieldsByAccess`/`stripFieldAccess`, `buildAccessRequest`.
- Utilidades existentes: `hiddenFieldNames`/`writeProtectedFieldNames` (`src/lib/auth/fields.ts:230/241`), `getCollection`/`getDb`, envelope `{ errors }` (`src/lib/api/errors.ts`).
- El formulario de colección agrupa Email y contraseñas al inicio para colecciones auth; edición incluye Change Password/Cancel y Force Unlock (`POST /api/{slug}/unlock`) con toasts i18n.
- La barra de acciones separa la acción principal del resto: `MoreActionsMenu.svelte` posiciona con `@floating-ui/dom` (`bottom-end`, `strategy: 'fixed'`, `offset`/`flip`/`shift`) un panel estilo Payload con las cinco acciones secundarias; `DocForm.svelte` construye la lista reactiva `moreActions` con las condiciones originales.
- Tipos de campo: `text | textarea | slug | image | boolean | number | datetime | relation` (`src/lib/flexi/types.ts:44-52`); `globals` ya tienen form propio (`GlobalView.svelte`).

## Estado frente al contrato

Las brechas G1–G6 y el panel de auth F9 están resueltos. Create/edit/delete/duplicate, field access, metadata SSR, confirmación de contraseña y desbloqueo desde el Admin están cubiertos por verificaciones SSR/i18n y pruebas de la API de auth.

## Implementación realizada

- **G2**: `buildFormMeta({ collection, user, mode })` en `src/lib/admin/form-meta.ts` → por campo: meta + `allowedCreate/allowedUpdate/allowedRead` (vía `resolveAccess({ owner: field, operation, req })`) + `writeProtected`; excluye `hiddenFieldNames`; inyecta `password` sintético en colecciones `auth` (create obligatorio, edit opcional/vacío=sin cambio).
- **G1/G3**: `create.astro` y `[id].astro` calculan la meta por SSR y montan `DocForm.svelte` (`client:load`):
  - `create.astro` → `mode='create'`, `initial` vacío.
  - `[id].astro` → `getDb().get` + `read` de colección/campos; doc no visible → "No encontrado".
- **G4**: `DocForm.svelte` render por tipo de campo (patrón `GlobalView.svelte`), disabled en campos restringidos/writeProtected; submit create→POST, save→PATCH; bots Delete (confirm) y Duplicate navegan; errores con `data.errors?.[0]?.message`.
- **G6**: `CollectionView.svelte` → eliminar input + handler, botón "Crear" →`/admin/c/{slug}/create`, prop `canCreate` (SSR) para ocultarlo si `access.create !== true`.
- **F8**: en auth con `verify`, mensaje de éxito "pendiente de verificación"; flujo verificado de extremo a extremo en el smoke test.
- **F9**: campos de auth arriba del formulario; create y Change Password requieren confirmación; Force Unlock llama al endpoint existente de la colección y notifica el resultado con Sonner.
- **F4.7**: `MoreActionsMenu.svelte` extrae el kebab inerte en un menú accesible (`aria-haspopup`/`role=menu`, teclado, click fuera y Escape); `DocForm.svelte` elimina los botones inline de Unpublish/Publish all/Unpublish all/Duplicate/Delete y los entrega como `actions` al menú, conservando `Save as draft`, Revert, schedule y trash.

## Verificación

- `pnpm typecheck` y `pnpm build` en verde.
- `pnpm --filter flexicms-test-suite exec vitest run astro/ssr/docform-actions-menu.spec.ts` (menú, floating-ui y condicionamiento de las cinco acciones).
- Smoke tests de create/edit/delete/duplicate en `posts` y `users`.
- Flujo de verificación de usuarios y field access comprobados.

## Riesgos

- **Colisión de rutas Astro**: `create.astro` (estático) debe vencer a `[id].astro` (dinámico). Verificar que `POST /admin/c/posts/create` no se resuelva como `[id]='create'`; en ese caso hacer el cheque de id en la página.
- **Password en edit**: enviada vacía alteraría el hash → no enviar el campo si queda vacío.
- **datetime**: conversión `datetime-local` ↔ ISO (zonas) — documentar y usar el mismo criterio que `GlobalView`.
- **Field access con `Where`**: V1 lo trata como restringido en UX; el servidor aplica su semántica real (sin regresión).
- **Relaciones**: IDs crudos en texto; validar el mensaje de error del servidor (400 de `findInvalidRelations`) se muestra bien.
- **`verify`**: al crear users desde el Admin el usuario queda `_verified=false`; el flujo de verificación se comprueba leyendo `_verificationToken` de BD o del dev-log (sin enviar email real si no se quiere).
