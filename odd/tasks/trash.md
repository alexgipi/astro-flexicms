# Trash system (soft delete)

Feature: `trash: true` por colección, paridad conceptual con `docs/trash/overview.mdx` (Payload).
Contrato de referencia: `docs/trash/overview.mdx`. Estado de código: rama `feature/trash-system`, **sin commits** de la feature (todo el trabajo está en el worktree).

## Specs
S1: Colecciones con trash: true deben filtrar deletedAt en listados por defecto.
S2: Botones All/Trash solo si trash activo; Trash enlaza a /admin/c/{slug}/trash.
S3: Modal de confirmación de borrado con checkbox "Skip trash" solo si trash activo.
S4: Ruta /admin/c/{slug}/trash y /trash/{id} funcionales.
S5: Documento trashed en vista readonly con banner y acciones Restore/Permanently Delete.
S6: Backend soft-delete (deletedAt) y permanent delete (trash: false).
S7: REST/Local API soportan trash param.
S8: Un documento con `deletedAt` no se abre en el form normal (`/admin/c/{slug}/{id}`): redirige 302 a `/admin/c/{slug}?notFound={id}`.
S9: El listado lee `?notFound={id}` y muestra, encima de la tabla, el aviso `El documento con ID {id} no se pudo encontrar. Puede haber sido eliminado o nunca haber existido, o puede que no tengas acceso a él.`
S10: "A new route is added at `/collections/:collectionSlug/trash`" y "The `Trash` view shows all documents that have a `deletedAt` timestamp" — la vista, incluida su recarga por paginación/búsqueda/orden, muestra **solo** documentos con `deletedAt`.
S11: Bulk actions en la vista Trash: "**Restore**" (limpia `deletedAt`), "**Delete**" (borrado definitivo) y "**Empty Trash**" ("select and permanently delete all trashed documents at once").
S12: En la vista de edición de un documento trashed "All fields are in a **read-only** state" y "Standard document actions (e.g., Save, Publish, Restore Version) are hidden and disabled" — incluye submit del form y autosave.
S13: "The available actions are **Restore** and **Permanently Delete**." y "Access to the **API**, **Versions**, and **Preview** views is preserved."
S14: "Access to the **API**, **Versions**, and **Preview** views is preserved" no habilita borrar ni editar un documento vivo desde la URL de trash: `/admin/c/{slug}/trash/{id}` solo es válida si el documento tiene `deletedAt`.
S15: Operaciones que respetan trash: `find`, `findByID`, `update`, `updateByID`, `delete`, `deleteByID`, `findVersions`, `findVersionByID`; "Passing `trash: true` to these operations will **include soft-deleted documents** in the query results" (y sin `trash: true` no deben alcanzarlos).
S16: Restore es una operación de primera clase: limpia `deletedAt`, pasa por la Local API (hooks `beforeChange`/`afterChange`, validación de campos, versión) y no escribe `_status` en colecciones sin drafts.
S17: "All trash-related actions (soft delete, permanent delete, restore) respect the `delete` access control defined in your collection config"; "**When trashing:** `data.deletedAt` will be set to a timestamp"; "**When permanently deleting:** `data` will be `undefined`".
S18: `deletedAt` no es un campo escribible por la API pública de update (`buildPatch`): trashear o restaurar por `PATCH` no puede saltear el access `delete` ni los hooks de delete.
S19: En el Admin, "when a user has permission to trash but not permanently delete": "The delete button will be visible", "The \"Delete permanently\" checkbox in the confirmation modal will be hidden".
S20: "It can no longer have a version **restored** until it is first restored from trash"; "Attempting to restore a version while the document is in trash will result in an error", y las versiones siguen siendo visibles desde la vista de trash.
S21: Cobertura: cada regla S1-S20 con al menos una verificación ejecutable que observe el efecto (soft delete, filtro por defecto, restore, access `data.deletedAt`, bulk de la vista Trash) y no solo la presencia de texto en los archivos.

## Tasks
- T1: Tipo Collection.trash + prop (done) — `packages/core/src/flexi/types.ts`, `src/collections/products.ts` (commit 61abe71)
- T2: Filtrado listCollection (done) — `packages/core/src/collections.ts` (S1, commit 61abe71)
- T3: Soft-delete backend (done) — `packages/core/src/local-api/operations.ts` (S6, commit 61abe71)
- T4: Links trash (done) — `CollectionView.svelte` (S2)
- T5: Vista readonly DocForm (done) — banner + acciones + fieldset disabled + guard de submit y autosave (S5, S12, commit 93c75a9)
- T6: Restore (done) — `flexicms.restore()` con access `delete`, hooks y versión; REST `PATCH {restore:true}` delega (S16, commit 61abe71)
- T7: Guard deletedAt en form normal + aviso `?notFound={id}` en el listado (done) — `scripts/trash-admin-check.ts`, `packages/core/src/admin/trash.ts`, `[id].astro`, `CollectionView.svelte` (S8, S9, commit 0d010ed)
- T8: La vista Trash conserva su filtro al recargar (done) — `CollectionView.load()` manda `trash=true` + `where[deletedAt][exists]=true` (S10, commit 93c75a9)
- T9: Guard de `trash/[id].astro` para documentos no trashed (done) — redirect al form normal / al listado (S14, commit 93c75a9)
- T10: Bulk actions reales en la vista Trash: Restore, Delete definitivo y Empty Trash (done) — (S11, commit 93c75a9)
- T11: Resto de operaciones con `trash` en Local API: findByID, update, updateByID, findVersions, findVersionByID + REST equivalente (done) — (S15, commit dca15cc)
- T12: Read-only efectivo en el form trashed: fieldset disabled, submit y autosave apagados (done) — (S12, commit 93c75a9)
- T13: Restore de primera clase en Local API (`restore` op) con access `delete`, hooks, validación y versión (done) — `operations.ts#restoreOperation`, `instance.ts`, `[col]/[id].ts` delega (S16, commit 61abe71)
- T14: `deletedAt` fuera de `buildPatch` (done) — `packages/core/src/casting.ts` ya no escribe el campo; se limpia solo desde `restore` (S18, commit 61abe71)
- T15: Access granular en el Admin: el checkbox "Skip trash" y el botón de borrado permanente dependen de `delete` con/sin `data` (done) — `canTrash`/`canDeletePermanently` en listado, form y vista Trash (S19, commit 0d010ed)
- T16: Guard de restore de versión sobre documento trashed (done) — `restoreVersionOperation` falla explícito; el historial se sigue viendo desde la vista trash (S20, commit dca15cc)
- T17: `delete` access recibe también `doc` en el camino de trashing (done) — `deleteByIdOperation` lee el objetivo antes de resolver access (S17, commit 61abe71)
- T18: Tests ejecutables de soft delete, filtro por defecto, restore, access, versions y bulk de la vista Trash (done) — `scripts/trash-test.ts` + `scripts/trash-admin-check.ts` (S21, commits 61abe71/0d010ed/93c75a9/dca15cc)
- T19: Registrar trash en `specs/` (done) — `specs/trash/{spec,plan,tasks}.md` + fila y detalle en `specs/README.md` (commit PENDIENTE_DOCS)
- T20: Separar del worktree los cambios no relacionados antes de commitear: `importMap.js` / `Field: CustomField.svelte` desactivado, rutas de `scripts/product-variations-*` (done — el worktree ya no los tiene; sólo queda `scripts/product-variations-admin-check.ts` con las rutas corregidas, sin commitear)

## Log
L1: User request: implement trash system per docs/trash/overview.mdx (reconstruido de la sesión anterior; no es el texto verbatim).
L2: "Cuando un documento está eliminado (en trash) con deletedAt. Al abrirlo en el form normal no debería permitirse. (...) Estoy en: http://localhost:4321/admin/c/products/trash/3c935725-859b-46e6-9d76-9656fe6bc69b (...) Si cambio la ruta quitando /trash dejando: http://localhost:4321/admin/c/products/3c935725-859b-46e6-9d76-9656fe6bc69b El formulario lo permite. Debería enviar a la pagina de la tabla de documentos con un query param y mostrar justo encima de la tabla algo asi: (...) Por ejemplo payload lo hace asi: ?notFound={id} Entonces en la pagina de la tabla puede leer ese query param para indicar el id en el mensaje rojo de alerta." — evidencia: `scripts/trash-admin-check.ts`; helpers en `packages/core/src/admin/trash.ts`; guard en `packages/astro/src/pages/admin/c/[collection]/[id].astro`; aviso en `packages/astro/src/components/admin/CollectionView.svelte` (S8, S9).
L3: "Esta rama implementa el sistema de trash. Revisa la doc de @docs/trash/overview.mdx y si se cumple todo. Ya hay un archivo odd tambien. @odd/tasks/trash.md pero no tengo claro si realmente esta todo bien cubierto y bien hecho. Verifica la doc y si esta todo bien implementado ok. Si crees que hay cosas pendientes o algo a mejorar porque está muy mal hecho vuelve a modificar el archivo de odd. De momento solo revisa y cuentame. No toques codigo"
L4: Revisión read-only (2026-06). El archivo ODD anterior solo cubría S8/S9 con evidencia y dejaba T5/T6 pending; se reescribió para cubrir toda la doc. Verificado: `pnpm typecheck` OK; `pnpm run test:trash:admin` OK. Brechas confirmadas leyendo código: `CollectionView.load()` recarga `/api/{slug}` sin `trash` ni `where[deletedAt][exists]=true` (T8); `trash/[id].astro` no llama `isTrashed` (T9); no hay Restore/Empty Trash en la vista Trash y el bulk DELETE vuelve a soft-deletear (T10); `DocForm` renderiza inputs editables, el submit llama `save()` y el autosave no excluye `trashed` (T12); `packages/astro/src/pages/api/[col]/[id].ts` restaura con `db.update` directo y escribe `_status` sin mirar drafts (T13); `packages/core/src/casting.ts` expone `deletedAt` al PATCH público (T14); `packages/core/src/versions/operations.ts` no bloquea restore de versión en trash (T16); Local API no conoce `trash` en findByID/update/updateByID/versions (T11); no hay GraphQL en FlexiCMS, la sección GraphQL de la doc es N/A.
L5: Implementación cerrada en slices sobre `feature/trash-system` (sin PR): 61abe71 core (schema, soft delete, restore op, `deletedAt` fuera de `buildPatch`, access con `doc`) · 0d010ed admin (links, modal, aviso `?notFound`, permisos granulares) · 93c75a9 vista Trash (filtro persistente, guard del doc vivo, bulk Restore/Delete/Empty Trash, read-only real) · dca15cc operaciones restantes (findByID/update/findVersions con `trash`, guard de restore de versión). Verificación: `pnpm typecheck` ✅, `pnpm run test:trash` ✅ (soft delete, filtro, restore, access, `deletedAt` no escribible, find/update/updateMany, versions), `pnpm run test:select` ✅, `pnpm test:versions:store`/`:api` ✅. `pnpm test` completo NO está verde por fallos **previos** a esta feature, verificados sobre `15363ee`: `test:join-create-prefill`, `test:geo`, `test:fields:option2`, `test:oleada` (bloques), `test:relationship`, `test:rich-text`, `test:ssr`, `test:admin-field-sidebar`, `test:versions:drafts` — dos causas: scripts con rutas `src/components|pages` (migración a `packages/`) y scripts que usan `createFlexicms` sin `setFlexicmsConfig`, que revientan en `resolveNestedWhere`. Slices >400 líneas: branch sin publicar, se resuelve con PRs encadenados al publicar (el repo no tiene delivery automático).
