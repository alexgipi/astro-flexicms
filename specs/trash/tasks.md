# Tasks Trash — Soft delete por colección

Checklist de ejecución. Ver `plan.md` para brechas/enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-12-27
- **Estado:** ✅ Implementado y verificado con `test/core/integration/trash.int.spec.ts`, `test/astro/ssr/trash-admin-check.spec.ts` y `test/core/integration/default-fields-custom-id.int.spec.ts` (override `deletedAt`); 2026-12-27 `count`/`findDistinct` trash-aware y tools de IA de trash (`content_findTrash`/`content_restore`/`content_restoreMany`/`content_emptyTrash`).

## Fase 0 — Contrato

- [x] Registrar el contrato de trash (R1–R8) y su estado en `specs/README.md`.
- [x] Documentar decisiones propias: `deletedAt` inyectado (o override `date` con `trash`), restore como operación, GraphQL fuera de alcance.

## Fase 1 — Core y schema (R1, R2)

- [x] `Collection.trash?: boolean` en `packages/core/src/flexi/types.ts`.
- [x] Inyectar `deletedAt` en `ensureSchema` y migrar tablas existentes con `syncColumns`.
- [x] Helpers `isTrashed`/`trashedWhere`/`notTrashedWhere` en `packages/core/src/trash.ts`.
- [x] Filtro por defecto en `find`, `listCollection`, `count` y `findDistinct`; `trash:true` incluye los soft-deleted.
- [x] `findByID` y `update`/`update by where` tratan un trashed como inexistente sin `trash:true`.

## Fase 2 — Borrado y restore (R3, R4)

- [x] Soft delete por defecto en `delete`/`deleteMany`; `trash:false` borra definitivamente.
- [x] No borrar archivos de uploads en el camino soft.
- [x] `restoreOperation` con el pipeline de update: hooks, validación y snapshot de versión.
- [x] `deletedAt` fuera de `buildPatch`; `restore` es la única vía de escritura.
- [x] REST: `?trash=true`, `{"trash":false}` y `{"restore":true}`.

## Fase 3 — Access control (R5)

- [x] `delete` con `data.deletedAt` + documento al trashear; `data` undefined al borrar para siempre.
- [x] Restore resuelve `delete` con `data.deletedAt`.
- [x] Permisos granulares en el Admin (`canTrash`, `canDeletePermanently`) en listado, form y vista Trash.

## Fase 4 — Admin (R6)

- [x] Pestañas All/Trash y ruta `/admin/c/{slug}/trash`.
- [x] Vista Trash con filtro persistente (`trash=true` + `where[deletedAt][exists]=true` en cada recarga).
- [x] Bulk Restore, Delete definitivo y Empty Trash.
- [x] Modal de borrado con "Skip trash" solo con permiso de borrado definitivo.
- [x] Guard `?notFound={id}` en el form normal y aviso en el listado.
- [x] Guard de documento vivo en `/admin/c/{slug}/trash/{id}`.
- [x] Form trashed read-only: fieldset disabled, submit sin guardar, autosave apagado, Restore/Permanently Delete disponibles.

## Fase 5 — Versions (R7)

- [x] `findVersions`/`findVersionByID` con `trash`.
- [x] Restore de versión bloqueado con 400 si el padre está en papelera.
- [x] Historial visible desde la vista de papelera.

## Fase 6 — Verificación (R8)

- [x] `test/core/integration/trash.int.spec.ts`: soft delete, filtro (incluidos `count` y `findDistinct` con y sin `trash`), restore, access, `deletedAt` no escribible, findByID/update/updateMany, versions; integración de tools IA contra Local API real en `test/ai/trash-tools.unit.spec.ts`.
- [x] `test/astro/ssr/trash-admin-check.spec.ts`: guard `?notFound`, permisos granulares, filtro persistente, bulk actions, read-only.
- [x] `pnpm run test:trash` verde.
- [x] `pnpm typecheck` verde.
- [x] `pnpm test:versions`, `pnpm test:ssr`, `pnpm test:collection-hooks`, `pnpm test:access`, `pnpm test:product-variations`, `pnpm test:select`, `pnpm test:admin-field-sidebar` verdes.
- [ ] `pnpm test` completo: bloqueado por fallos **previos** a esta feature en `test:join-create-prefill`, `test:geo` y `test:fields:option2` (scripts que asumen el repo anterior a la migración a `packages/` o que no llaman `setFlexicmsConfig`); verificado sobre `15363ee`.
