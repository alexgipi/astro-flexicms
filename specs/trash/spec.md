# Spec Trash — Soft delete por colección

- **Referencia:** `docs/trash/overview.mdx` (Payload; guía conceptual adaptada a FlexiCMS, no contrato literal).
- **Ámbito:** `Collection.trash`, campo `deletedAt`, borrado soft/permanente, `restore`, soporte en Local API/REST, access control y vistas del Admin (listado + vista Trash).
- **Última actualización:** 2026-12-27
- **Estado:** ✅ Implementado y verificado con `test/core/integration/trash.int.spec.ts`, `test/astro/ssr/trash-admin-check.spec.ts` y `test/core/integration/trash-drafts-find.int.spec.ts` (corrección 2026-12-16: con Drafts activos el filtro de papelera se aplica sobre el snapshot de versión, que puede ser anterior al trash/restore; `deletedAt` se toma ahora siempre de la fila base en `find`/`findByID`; 2026-12-27: `count` y `findDistinct` también excluyen papelera por defecto y aceptan `trash: true`).
- **Relacionado:** [`../local-api/spec.md`](../local-api/spec.md), [`../rest-api/spec.md`](../rest-api/spec.md), [`../versions/spec.md`](../versions/spec.md), [`../access-control/spec.md`](../access-control/spec.md).

## Contexto y decisiones

Soft delete permite marcar documentos como eliminados sin perderlos: el documento recibe un `deletedAt` y puede restaurarse, listarse aparte o borrarse definitivamente. FlexiCMS sigue el comportamiento de Payload con estas decisiones propias:

1. `deletedAt` es un campo **inyectado por el esquema** cuando no se declara. Puede declararse como override `date` en `fields` (solo con `trash: true`, `../fields/default-fields/spec.md` R4.2) para personalizar su configuración, pero **no es escribible desde el body público** de `create`/`update` (`buildRecord`/`buildPatch` lo excluyen): trashear y restaurar siguen siendo operaciones.
2. Trashear y restaurar son **operaciones** (`delete` con soft delete, `restore`) con su propio access (`delete`) y su ciclo de hooks; nunca efectos colaterales de un `update`.
3. Un documento en papelera no es alcanzable por `findByID`/`update`/`updateMany`/`findVersions` sin `trash: true`. Ese flag es el único interruptor de visibilidad.
4. El Admin separa dos permisos: trashear (access `delete` con `data.deletedAt`) y borrar definitivamente (access `delete` con `data` undefined).
5. GraphQL no existe en FlexiCMS; la sección GraphQL de la referencia de Payload no aplica.

## Requisitos

### R1 — Configuración y esquema

- **R1.1** Una Collection acepta `trash?: boolean`; default `false`.
- **R1.2** Con `trash: true`, `ensureSchema` inyecta `deletedAt` (tipo `date`) en el esquema de la colección, incluida la migración de tablas ya existentes. Si la colección declara `deletedAt` como `date`, ese override sustituye al inyectado (`collectionSchemaFields`) sin duplicar columna.
- **R1.3** Sin `trash: true` no se inyecta `deletedAt` y el borrado sigue siendo definitivo.

### R2 — Visibilidad por defecto

- **R2.1** `find` y el listado del Admin excluyen documentos con `deletedAt` salvo `trash: true`. Con `draft: true` el estado de papelera se lee de la fila base, no del snapshot de versión (el snapshot puede ser anterior al trash/restore); evidencia: `test/core/integration/trash-drafts-find.int.spec.ts`.
- **R2.2** `trash: true` **incluye** los soft-deleted; para ver **solo** trashed hay que combinarlo con `where: { deletedAt: { exists: true } }`.
- **R2.3** `findByID` devuelve 404 si el documento está en papelera y no se pidió `trash: true`.
- **R2.4** `update`/`update by where` no alcanzan documentos en papelera sin `trash: true`.
- **R2.5** `findVersions`/`findVersionByID` omiten las versiones de documentos en papelera sin `trash: true`.
- **R2.6** `count` y `findDistinct` aplican la misma visibilidad que `find`: excluyen documentos con `deletedAt` salvo `trash: true`. REST `GET /api/{col}/count` acepta `?trash=true`.

### R3 — Borrado

- **R3.1** `delete` por `id` o por `where` hace soft delete por defecto cuando la colección tiene `trash: true`, y devuelve el documento con `deletedAt`.
- **R3.2** `trash: false` fuerza borrado definitivo; el soft delete no borra archivos de uploads.
- **R3.3** REST: `DELETE /api/{col}` y `DELETE /api/{col}/{id}` aceptan `{"trash": false}` en el body JSON; un body inválido no toca datos.

### R4 — Restore

- **R4.1** `flexicms.restore({ collection, id })` limpia `deletedAt` y devuelve el documento restaurado.
- **R4.2** Restore corre el pipeline de update: `beforeChange`/`afterChange`, hooks de campo y snapshot de versión. **No valida campos requeridos** (decisión 2026-02): el documento vuelve de la papelera tal como estaba, igual que un draft se guarda con requeridos vacíos; el doc restaurado con requeridos incompletos se corrige editándolo.
- **R4.3** Restore no cambia `_status`: el documento vuelve con el estado que tenía. `restoreAsPublished: true` lo deja publicado.
- **R4.4** Restore en una colección sin `trash`, o sobre un documento vivo, falla con 400 explícito.
- **R4.5** REST: `PATCH /api/{col}/{id}` con `{"restore": true}` delega en `flexicms.restore`.

### R5 — Access control

- **R5.1** Trashear resuelve `delete` con `data: { deletedAt }` y el documento objetivo.
- **R5.2** Borrar definitivamente resuelve `delete` con `data: undefined`.
- **R5.3** Restore resuelve `delete` con `data: { deletedAt }`.
- **R5.4** `deletedAt` no es escribible desde el body público: trashear/restaurar por `update` no es posible.
- **R5.5** En el Admin, el botón de borrado aparece si el usuario puede trashear **o** borrar definitivamente, y el checkbox "Skip trash" solo si puede borrar definitivamente.

### R6 — Admin

- **R6.1** El listado muestra las pestañas All/Trash solo con `trash: true`; Trash enlaza a `/admin/c/{slug}/trash`.
- **R6.2** La vista Trash lista **solo** documentos con `deletedAt`, también después de paginar, buscar, ordenar o borrar.
- **R6.3** Bulk actions de la vista Trash: Restore, Delete definitivo y Empty Trash.
- **R6.4** Abrir un documento trashed desde el form normal redirige 302 a `/admin/c/{slug}?notFound={id}` y el listado muestra el aviso con ese ID.
- **R6.5** `/admin/c/{slug}/trash/{id}` solo renderiza documentos trashed; un documento vivo o una colección sin trash redirigen.
- **R6.6** En la vista de un documento trashed todos los campos son read-only, se ocultan las acciones de guardado/publicación, el submit del form no guarda y el autosave no corre. Restore y Permanently Delete quedan disponibles y las versiones siguen visibles.
- **R6.7** El modal de borrado del listado ofrece "Skip trash and delete permanently" solo con `trash: true` y permiso de borrado definitivo.

### R7 — Versions

- **R7.1** Restaurar una versión de un documento en papelera falla con 400 y un mensaje que indica restaurar el documento primero.
- **R7.2** El historial de versiones de un documento trashed se sigue viendo desde su vista de papelera (`trash: true`).

### R8 — Verificación

- **R8.1** `test/core/integration/trash.int.spec.ts` cubre R2–R5 y R7 con la Local API real sobre el adaptador en memoria.
- **R8.2** `test/astro/ssr/trash-admin-check.spec.ts` compila los componentes y verifica el cableado de R6.
- **R8.3** `pnpm test:trash` y `pnpm typecheck` pasan.

## Definition of Done

- [x] R1: `trash` tipado, `deletedAt` inyectado y migrado, o sustituido por override `date` sin duplicar columna; borrado definitivo sin la flag. Evidencia: `test/core/integration/default-fields-custom-id.int.spec.ts`.
- [x] R2: `find`/`findByID`/`update`/`updateMany`/`findVersions`/`findVersionByID`/`count`/`findDistinct` respetan `trash`; evidencia `test/core/integration/trash.int.spec.ts`.
- [x] R3: soft delete por defecto, permanente con `trash: false`, REST con body JSON validado.
- [x] R4: `restore` como operación con hooks, validación y versión; REST delega.
- [x] R5: access `delete` con `data.deletedAt`/`undefined`, `deletedAt` fuera de `buildRecord`/`buildPatch` (incluso con override declarado) y permisos granulares en el Admin.
- [x] R6: pestañas, vista Trash correcta y persistente, bulk actions, aviso `?notFound`, guard del documento vivo y form read-only.
- [x] R7: restore de versión bloqueado en papelera e historial visible.
- [x] R8: `pnpm test:trash` y `pnpm typecheck` verdes.

## Decisiones y límites

- El nombre canónico del contexto es `flexicms`; la nomenclatura `payload` de la referencia no se propaga al código.
- `deletedAt` se guarda como ISO string en la fila base; el filtro por defecto es `deletedAt IS NULL` (`exists: false`), de modo que un restore con `null` vuelve a ser visible.
- La vista Trash del Admin usa el access `read` para listar (igual que el listado normal) y el access `delete` para las acciones; no se añadió un access específico de trash.
- GraphQL queda fuera de alcance porque FlexiCMS no expone GraphQL.
