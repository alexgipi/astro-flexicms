# Tasks Join Field — FlexiCMS

Checklist de ejecución. Ver `plan.md` para el enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-12-26
- **Estado:** ✅ Local API, prefill contextual, Admin sin Type con drawers Edit/create y paridad visual Payload del campo Join (tabla, column selector y acciones) verificados en navegador; QA visual/teclado del drawer completada el 2026-12-26 (`specs/admin-panel/form-drawer/`).

## Fase 0 — Bloqueante (roadmap Local API)

- [x] Arquitectura de Local API o capa de read reutilizable para REST y Local API

## Fase 1 — Tipos y config

- [x] `JoinField` en la unión (`src/lib/flexi/types.ts`) — `collection`, `on`, `where?`, `defaultLimit?`, `defaultSort?`, `maxDepth?`, `admin.defaultColumns?`
- [x] `validateConfig`: `collection` existe; `on` es relationship/upload hacia esta colección; límites y `where` (`validateFieldConfig` + `validateJoinTargets` en `src/lib/flexi/config-helpers.ts`)
- [x] Validación de `defaultSort` y `admin.defaultColumns` contra columnas conocidas de la colección objetivo

## Fase 2 — Resolución en read (shape parity R5)

- [x] Query `collection` con `{ [on]: { equals/contains: id } }` + `where` + `defaultLimit` + `maxDepth` (`resolveJoins` en `src/lib/local-api/operations.ts`)
- [x] Acceso `read` sobre `collection`; `hidden` excluye (off con `showHiddenFields`)
- [x] Shape `{docs, hasNextPage}` con probe `limit + 1`; `totalDocs` vía `countOperation` solo con `count: true`
- [x] `defaultSort` del campo + options por join (`joins[field]`: `limit`/`where`/`sort`/`count`) y `joins: false`
- [x] Helper `parseSortParam` (`src/lib/parse-sort.ts`) reutilizado por `?sort=` de listados
- [x] REST: `parseJoins` (`src/lib/parse-joins.ts`) + wiring en `[col].ts`, `[col]/[id].ts`, `globals/[global].ts`; `?joins[field][prop]=...`

## Fase 3 — Admin (R6)

- [x] Meta de join en `form-meta.ts` (`joinTypeLabel`, `joinColumns` resueltos con `useAsTitle` por columna relación, `disableRowTypes`, `allowCreate`)
- [x] `JoinField.svelte` (tabla read-only sin Type + columnas + Edit + "Ver todos" + "Nuevo {target}" en drawer) y branch en `FieldRenderer.svelte`; celdas de columnas relación renderizan el `useAsTitle` del target (fallback `id`).
- [x] SSR: `resolveJoins(..., { depth: 1 })` en `src/pages/admin/c/[collection]/[id].astro` y `src/pages/admin/g/[global].astro` (globals ahora SSR con `initial` en `GlobalView`, ya no fetchean on-mount)
- [x] `field-form.ts`: `join` nunca se serializa al body (formats como read-only)
- [x] `populate.ts`: los docs referenciados se strippean de campos ocultos de su colección (`password`, `_verificationToken`, …) — antes viajaban enteros a depth ≥1 (seguridad, parity Payload)
- [x] Drawer inline de edición/creación, permisos, prefill seguro y refresh del Join (detalle en `specs/admin-panel/form-drawer/`).

## Fase 3.1 — Crear un documento relacionado desde Join (Payload parity)

- [x] Pasar contexto del padre persistido al flujo de creación iniciado por `admin.allowCreate`.
- [x] Resolver en servidor el Join, la colección destino y el campo `on`; preseleccionar en el formulario hijo el ID del padre en esa relación.
- [x] Validar permisos y que la relación `on` apunte a la colección padre; ignorar contexto inválido o alterado.
- [x] Verificar que, al guardar, el documento hijo queda relacionado mediante su campo `on` y aparece al volver a leer el Join.
- [x] Añadir pruebas de prefill, creación Local API y rechazos de contexto inválido en `scripts/join-create-prefill-test.ts`.

## Fase 3.2 — Drawer y presentación Admin (spec `admin-panel/form-drawer`)

- [x] Quitar la columna Type; dejar las columnas efectivas del Join como primera columna visible.
- [x] Mostrar acción Edit en la primera columna y abrir edición del hijo en el drawer.
- [x] Abrir creación desde "Nuevo {target}" en drawer y conservar el prefill `on` validado por servidor.
- [x] Refrescar la tabla Join tras guardar/crear sin escribir el campo virtual en el padre.
- [x] Mantener `disableRowTypes` sin efecto visual por compatibilidad; no renderizar Type.
- [x] Cubrir permisos, create/edit, Drafts y refresh con pruebas API/SSR; actualizar DoD y README.

## Fase 3.3 — Paridad visual Payload del campo Join

- [x] Cabecera con label integrado, acción Add new/Nuevo {target} y botón Columns (pill con chevron).
- [x] Tabla Payload-style: celdas con tokens de tema, cabecera con sort asc/desc, zebra, primer cell con valor + Edit y sin columna Type.
- [x] Selector de columnas en pills: todas las columnas disponibles del target (`joinAvailableColumns`), selección/deselección y drag reorder.
- [x] Joins `orderable`: botón de sort manual en la cabecera de drag handles; al ordenar por un campo los handles quedan `disabled` con cursor `not-allowed`, y al pulsar el botón se vuelve al orden manual.
- [x] Footer sin número de items; solo enlace "Ver todos" cuando `hasNextPage`.
- [x] Verificado visualmente en navegador contra el Admin de Payload (tabla y editor de columnas abierto/cerrado).

## Fase 4 — Verificación

- [x] Un `join` devuelve `{docs, hasNextPage}` (+`totalDocs` con count) en Local API y REST
- [x] `defaultSort`/`joins.sort`/`joins.limit`/`joins.where`/`joins.count` aplican correctamente; `joins: false` desactiva
- [x] Sin permiso `read` sobre `collection` no se expone (`overrideAccess:false` → `{docs:[],hasNextPage:false}`; con override, paridad Payload)
- [x] Admin SSR resuelve la tabla con columnas efectivas sin Type; durante la hidratación se habilita Edit tras resolver permisos; sin volcar secrets (`password`/`_verificationToken`). `test/fields/joins-test.int.spec.ts` verifica 32 casos.
- [x] El formulario hijo iniciado desde Join muestra la relación padre preseleccionada; `pnpm run test:join-create-prefill`, typecheck, SSR y build pasan.
- [x] QA visual/teclado del drawer Join en navegador (2026-12-26: `jf-edit` abre Variant en `FormDrawer` embebido con badge ID/estado Published, cierre por backdrop/Escape y foco restaurado; drawer anidado Pants→Clothing y focus trap en 640px; reorder por teclado ↑/↓ con `aria-live`; evidencia en `specs/admin-panel/form-drawer/tasks.md`).

> Verificado en `test/local-api/local-api-test.int.spec.ts` (90/90) + `test/fields/joins-test.int.spec.ts` (32/32): shape/parity de Local API y REST, errores 400, formularios relacionados autorizados, prefill/draft bootstrap, Join SSR sin Type, columnas/useAsTitle/sin secrets y aislamiento entre docs. Tipo `join` no persistido y `select:{}` (no se proyecta) siguen cubiertos. Paridad visual del campo Join (tabla y selector de columnas) verificada en navegador contra Payload; QA visual/teclado del drawer pendiente.
