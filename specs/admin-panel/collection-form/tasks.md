# Tasks Form de Colección (create / edit) — FlexiCMS

Checklist de ejecución. Ver `plan.md` para el enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-12-13
- **Estado:** completado (formularios estándar y auth; verificado contra posts/users/media; acciones secundarias en menú flotante F4.7).

## Fase 1 — Meta de formulario (F2)

- [x] `src/lib/admin/form-meta.ts`: `buildFormMeta({ collection, user, mode })` + tipo `FormFieldMeta` (`name, type, label, required, unique, hasMany, relationTo, writeProtected, allowedCreate, allowedUpdate, allowedRead`)
- [x] Excluir `hiddenFieldNames` (campos hidden + inyectados por auth) y campos de auth escritura-protegida
- [x] Campo sintético `password` en colecciones auth: create obligatorio, edit opcional (vacío = no enviar)

## Fase 2 — Rutas SSR (F1)

- [x] `src/pages/admin/c/[collection]/create.astro` → `DocForm` modo create; verificar que gana sobre `[id]`
- [x] `src/pages/admin/c/[collection]/[id].astro`: cargar doc con `getDb().get`; no visible por `read` → "No encontrado"; render `DocForm` modo edit
- [x] `c/[collection].astro`: computar `canCreate` (colección `access.create` del admin) y pasarlo al listado

## Fase 3 — `DocForm.svelte` (F3, F4)

- [x] Render por tipo: text/slug/image, textarea, boolean, number, datetime (ISO), relation (ids; hasMany coma), password
- [x] Campos restringidos (`allowedCreate/allowedUpdate === false`) omitidos/disabled; `writeProtected` disabled en edit; `required` en inputs
- [x] Create → `POST /api/{slug}` → navigate a `/admin/c/{slug}/{id}`
- [x] Save → `PATCH /api/{slug}/{id}` → refresco con `doc` devuelto
- [x] Delete con confirm → `DELETE /api/{slug}/{id}` → back al listado
- [x] Duplicate → `POST /api/{slug}/{id}/duplicate` → navigate al nuevo doc
- [x] Botones Delete/Duplicate condicionados a `canDelete`/`canDuplicate`
- [x] Errores con envelope `data.errors?.[0]?.message`

## Fase 4 — Listado (F6)

- [x] `CollectionView.svelte`: eliminar input "Nuevo título" + handler
- [x] Botón "Crear" → `/admin/c/{slug}/create` (oculto si `canCreate === false`)
- [x] Sin regresión: columnas, paginación, delete individual/batch, duplicate del listado

## Fase 5 — Estilos y verificación (F7, F8, DoD)

- [x] Estilos scoped con `--admin-*` (grid del form, acciones alineadas)
- [x] Flujo verify end-to-end: crear user con `auth.verify` → `_verified=false` → `POST /api/users/verify/{token}` → login OK
- [x] Field access en UX: campo con `access.create=false` no aparece en create ni persiste en el servidor (`renderable()` + `filterFieldsByAccess`; cubierto por unit tests)
- [x] `pnpm typecheck` + `pnpm build` en verde
- [x] Smoke: create/edit/delete/duplicate en posts y users; suite `access-control-test.ts` sin regresión (30/30)

## Notas de verificación

- Rutas: `/admin/c/posts` (botón "Crear", sin input title), `/admin/c/posts/create`, `/admin/c/posts/{id}` (form + delete + duplicate).
- Crear un `users` desde el Admin deja el usuario pendiente de verificación (mensaje visible).
- El error 403/400 del servidor se muestra como texto del envelope, no como página en blanco.

## Fase 6 — Campos y acciones de auth (F9)

- [x] Panel `auth-fields collection-edit__auth` al inicio; Email y contraseña no se duplican en los campos ordinarios.
- [x] Create muestra Email, New Password y Confirm Password requeridos; valida coincidencia y envía solo `password`.
- [x] Edit muestra Email, Change Password y Force Unlock; Cancel descarta los valores; el guardado normal actualiza la contraseña confirmada.
- [x] Force Unlock envía `POST /api/{slug}/unlock` con el email del documento y muestra toast de éxito/error.
- [x] Claves i18n completas para `en`/`es`/`ca`/`fr`; `DocForm` compila en SSR y prueba de traducciones pasa.

## Fase 7 — Barra de acciones limpia con menú flotante (F4.7)

- [x] `MoreActionsMenu.svelte`: kebab con `aria-haspopup="menu"` y panel posicionado con `@floating-ui/dom` (`autoUpdate`, `computePosition`, `bottom-end`, `strategy: 'fixed'`, `offset`/`flip`/`shift`), estilo Payload, cierre por click fuera/Escape/selección, navegación por teclado y ocultación sin acciones.
- [x] `DocForm.svelte`: `moreActions` derivado con Unpublish, Publish all locales, Unpublish all locales, Duplicate y Delete bajo las mismas condiciones (drafts, `localizedStatus`, `effectiveStatus`, `canSave`/`canDelete`/`canTrash`/`canDuplicate`, `activeSave`/`lockDisabled`); se eliminan los botones inline y el CSS muerto.
- [x] `Save as draft`, `Revert to published`, schedule publish y la vista trash conservan su UI; `create` no muestra el menú.
- [x] Evidencia: `test/astro/ssr/docform-actions-menu.spec.ts` (SSR, floating-ui, a11y, condicionamiento), `test/astro/ssr/docform.ssr.spec.spec.ts`, `test/astro/ssr/trash-admin-check.spec.ts`, `test/astro/ssr/localization-admin.ssr.spec.ts`; `pnpm --filter @flexicms/astro typecheck` y `test:ssr` en verde.
