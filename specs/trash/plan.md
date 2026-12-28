# Plan Trash — Soft delete por colección

Brechas frente al contrato de `spec.md` y enfoque de implementación. `specs/README.md` es la fuente de progreso.

- **Última actualización:** 2026-12-27
- **Estado:** ✅ Implementado y verificado con `test/core/integration/trash.int.spec.ts`, `test/astro/ssr/trash-admin-check.spec.ts` y `test/core/integration/default-fields-custom-id.int.spec.ts` (override `deletedAt`); 2026-12-27 `count`/`findDistinct` trash-aware y tools de IA de trash (`content_findTrash`/`content_restore`/`content_restoreMany`/`content_emptyTrash`).

## Estado actual

- `packages/core/src/trash.ts` expone `isTrashed`/`trashedWhere`/`notTrashedWhere`; `Collection.trash` está tipado en `packages/core/src/flexi/types.ts`.
- `ensureSchema` inyecta `deletedAt` (date) y `syncColumns` lo añade a tablas existentes, así que activar `trash` en una colección ya creada no requiere migración manual.
- `find`/`listCollection`/`count`/`findDistinct` filtran `deletedAt exists:false` por defecto; `count`/`findDistinct` aceptan `trash:true`, y `GET /api/{col}/count` acepta `?trash=true`. `findByID` y `update` (por id y por `where`) tratan un documento en papelera como inexistente sin `trash:true`.
- `delete`/`deleteMany` hacen soft delete por defecto y borrado definitivo con `trash:false`, sin tocar archivos de uploads en el camino soft. El access `delete` recibe `data.deletedAt` + el documento al trashear, y `data` undefined al borrar para siempre.
- `restore` es una operación de la Local API (`operations.ts#restoreOperation`): resuelve el access `delete` con `data.deletedAt` y corre el pipeline de update (hooks, validación, versión). `deletedAt` ya no se escribe desde `buildPatch`, así que un `PATCH {deletedAt}` no puede trashear ni restaurar.
- REST: `?trash=true` en `GET /api/{col}` y `GET /api/{col}/{id}`; `{"trash":false}` en los `DELETE`; `{"restore":true}` en `PATCH /api/{col}/{id}`; `?trash=true` en los endpoints de Versions.
- Versions: `findVersions`/`findVersionByID` omiten versiones de padres trashed sin `trash:true`; `restoreVersion` falla con 400 si el padre está en papelera.
- Admin: pestañas All/Trash, vista `/admin/c/{slug}/trash` con filtro persistente y bulk Restore/Delete definitivo/Empty Trash, guard `?notFound={id}` en el form normal, guard de documento vivo en la vista de papelera, form trashed realmente read-only (fieldset disabled, submit y autosave apagados) y permisos granulares `canTrash`/`canDeletePermanently`.

## Brechas frente al contrato

| # | Brecha | Requisitos | Impacto |
|---|---|---|---|
| G1 | `Collection.trash` + `deletedAt` en schema | R1 | ✅ Resuelta: tipo, inyección y migración de columnas. |
| G2 | Filtro por defecto y `trash:true` en todas las operaciones | R2 | ✅ Resuelta en find/findByID/update/updateMany/versions/count/findDistinct. |
| G3 | Soft delete vs borrado definitivo + REST | R3 | ✅ Resuelta con `trash:false` y body JSON validado. |
| G4 | Restore como operación de primera clase | R4 | ✅ Resuelta con `restoreOperation` + pipeline de update. |
| G5 | Access `delete` con/sin `data` y `deletedAt` no escribible | R5 | ✅ Resuelta; permisos granulares reflejados en el Admin. |
| G6 | Vista Trash correcta en el Admin | R6 | ✅ Resuelta: filtro persistente, guard de documento vivo, bulk actions y read-only real. |
| G7 | Versions y trash | R7 | ✅ Resuelta: guard de restore de versión e historial visible con `trash:true`. |
| G8 | Cobertura ejecutable | R8 | ✅ `test/core/integration/trash.int.spec.ts` (Local API real) + `test/astro/ssr/trash-admin-check.spec.ts` (cableado Admin). |

## Enfoque y límites

- El filtro por defecto se implementa como `where` (`deletedAt IS NULL`) en lugar de una columna virtual, para no tocar el contrato del adaptador de base de datos.
- Restore reutiliza `updateByIdOperation` con un parámetro interno (`restore`) que inyecta `deletedAt: null` después de `buildPatch` y saltea el access `update`; el access `delete` ya se resolvió antes. Así hereda hooks, validación, versión y profundidad sin duplicar el pipeline.
- Las versiones no se borran al trashear: el historial sigue existiendo y se consulta con `trash:true` desde la vista de papelera.
- GraphQL queda fuera de alcance (FlexiCMS no expone GraphQL).
