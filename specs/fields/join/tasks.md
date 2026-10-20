# Tasks Join Field — FlexiCMS

Checklist de ejecución. Ver `plan.md` para el enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-10-20
- **Estado:** ✅ Local API y prefill contextual implementados y verificados; ⚠️ Admin actual conserva Type/enlaces; drawer, Edit y tabla sin Type especificados en `specs/admin/form-drawer/`, pendientes de implementación.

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
- [x] `JoinField.svelte` (tabla read-only con Type + columnas + "Ver todos" + "Nuevo {target}") y branch en `FieldRenderer.svelte`; celdas de columnas relación renderizan el `useAsTitle` del target (fallback `id`), espejo del listado (`CollectionView.renderRelation`)
- [x] SSR: `resolveJoins(..., { depth: 1 })` en `src/pages/admin/c/[collection]/[id].astro` y `src/pages/admin/g/[global].astro` (globals ahora SSR con `initial` en `GlobalView`, ya no fetchean on-mount)
- [x] `field-form.ts`: `join` nunca se serializa al body (formats como read-only)
- [x] `populate.ts`: los docs referenciados se strippean de campos ocultos de su colección (`password`, `_verificationToken`, …) — antes viajaban enteros a depth ≥1 (seguridad, parity Payload)
- [ ] **Fuera de alcance:** drawer inline de creación (requiere `GET /api/admin/form-meta`, `DocForm` `prefill`/`embedded`, refresh del join)

## Fase 3.1 — Crear un documento relacionado desde Join (Payload parity)

- [x] Pasar contexto del padre persistido al flujo de creación iniciado por `admin.allowCreate`.
- [x] Resolver en servidor el Join, la colección destino y el campo `on`; preseleccionar en el formulario hijo el ID del padre en esa relación.
- [x] Validar permisos y que la relación `on` apunte a la colección padre; ignorar contexto inválido o alterado.
- [x] Verificar que, al guardar, el documento hijo queda relacionado mediante su campo `on` y aparece al volver a leer el Join.
- [x] Añadir pruebas de prefill, creación Local API y rechazos de contexto inválido en `scripts/join-create-prefill-test.ts`.

## Fase 3.2 — Drawer y presentación Admin (spec `admin/form-drawer`)

- [ ] Quitar la columna Type; dejar las columnas efectivas del Join como primera columna visible.
- [ ] Mostrar acción Edit en la primera columna y abrir edición del hijo en el drawer.
- [ ] Abrir creación desde "Nuevo {target}" en drawer y conservar el prefill `on` validado por servidor.
- [ ] Refrescar la tabla Join tras guardar/crear sin escribir el campo virtual en el padre.
- [ ] Mantener `disableRowTypes` solo por compatibilidad o retirarlo conforme a la implementación; no renderizar Type.
- [ ] Cubrir UI, permisos, create/edit, Versions/Drafts y refresh; actualizar DoD y README al cierre.

## Fase 4 — Verificación

- [x] Un `join` devuelve `{docs, hasNextPage}` (+`totalDocs` con count) en Local API y REST
- [x] `defaultSort`/`joins.sort`/`joins.limit`/`joins.where`/`joins.count` aplican correctamente; `joins: false` desactiva
- [x] Sin permiso `read` sobre `collection` no se expone (`overrideAccess:false` → `{docs:[],hasNextPage:false}`; con override, paridad Payload)
- [x] Admin SSR resuelve la tabla con columnas efectivas; columnas relación renderizan `useAsTitle`; sin volcar secrets (`password`/`_verificationToken`). La presentación legacy con Type/enlaces está pendiente de reemplazo por Fase 3.2.
- [x] El formulario hijo iniciado desde Join muestra la relación padre preseleccionada; `pnpm run test:join-create-prefill`, typecheck, SSR y build pasan.

> Verificado en `scripts/local-api-test.ts` (90/90) + `scripts/joins-test.ts` (24/24): shape + parity de options en Local API y REST, errores 400 (limit/opción/where inválidos), owner poblado con `email` (useAsTitle) y sin campos ocultos, admin SSR (Type + columnas + useAsTitle + sin secrets) y aislamiento entre docs. Tipo `join` no persistido y `select:{}` (no se proyecta) siguen cubiertos.
