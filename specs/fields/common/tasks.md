# Tasks Fields (Common) — FlexiCMS

Checklist de ejecución. Ver `plan.md` para el enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-11-08
- **Estado:** Fases 0–7 de infraestructura común implementadas; labels de campo localizables para el Admin; `admin.position` main/sidebar implementado y verificado (`../../admin-panel/field-sidebar/`, `test/astro/ssr/admin-field-sidebar-test.spec.ts`). Pendientes: layout `width`, `localized` de valores de contenido, `virtual`, `admin.components.*` y `condition`/`validate` anidados.

## Fase 0 — Renombrado de tipos (bloqueante)

`image → upload`, `relation → relationship`, `boolean → checkbox`, `datetime → date` en:

- [x] `src/lib/flexi/types.ts` (`FieldType`, `CollectionField`)
- [x] `src/lib/flexi/config-helpers.ts` (reglas de `relationship`)
- [x] `src/lib/flexi/index.ts` (re-export, si aplica)
- [x] `src/lib/casting.ts` (casos `upload`/`checkbox`/`date`/`relationship`)
- [x] `src/lib/populate.ts`, `src/lib/nested-where.ts`, `src/lib/collections.ts` (`type === 'relationship'`)
- [x] `packages/db/src/postgres.ts` y `packages/db/src/mongo.ts` (mapping `upload`, `checkbox`, `date`, `relationship`)
- [x] `src/lib/search.ts`, `src/lib/slug.ts` (flag), `src/lib/auth/{fields,sessions}.ts`, `src/components/admin/{GlobalView,DocForm,CollectionView}.svelte`
- [x] `flexicms.config.ts` (ejemplos `checkbox`, `relationship`, `upload`)
- [x] `specs/queries/depth/spec.md` (ejemplo `type: 'relation'` → `'relationship'`)

## Fase 1 — Modelo de tipos (R1/R2)

- [x] `FieldBase` con opciones comunes + `AdminField` (title: `description`, `condition`, `readOnly`, `hidden`, `disabled`, `width`, `position`, `style`, `className`)
- [x] Unión discriminada `Field` (23 tipos; definidos en `spec.md` R1/R10)
- [x] Opciones admin por tipo: `TextAdminOptions` (`placeholder`, `autoComplete`) y `TextareaAdminOptions` (`placeholder`, `rows`) en `types.ts`
- [x] `FieldBase.label` acepta un string o un mapa por idioma; se serializa al Admin y se resuelve con el idioma activo/fallback sin afectar datos de documento (`packages/core/src/flexi/labels.ts`, `test/core/unit/collection-labels.unit.spec.ts`)
- [x] `Collection`/`Global` usan `fields: Field[]`
- [x] Adaptadores y casting consumen la unión sin fallos (fallback explícito para tipos pendientes; `validateConfig` los bloquea)
- [x] `validateConfig` actualizado (props de `relationship` solo en ese tipo; regla de `upload.relationTo`; whitelist de tipos implementados) — reglas per-field extraídas a `validateFieldConfig` (reutilizable)

## Fase 2 — Sanitize y serialización (R3)

- [x] `sanitizeFields` (defaults + validación via `validateFieldConfig`) — `src/lib/flexi/client-field.ts`
- [x] `toClientField` (whitelist serializable + assert en dev de "ninguna función al cliente")
- [x] `serializeFunctions` / rehidratación (`condition`/`validate`/`defaultValue` con `fn.toString()` + `new Function`)
- [x] Wiring al Admin: `form-meta.ts` (forms de colección) usa `toClientField`; la página global `g/[global].astro` envía `toNestedFieldMeta` (FormFieldMeta recursivo)

## Fase 3 — UI de campos (R2 aplicado; `array` ya anidado)

- [x] `FieldWrapper.svelte` (label, `*` required, hint "solo lectura", description, error) + visibilidad por `condition`
- [x] `TextField.svelte` (input/textarea con placeholder, rows, maxlength, readonly, disabled, autoComplete)
- [x] Integrado en `DocForm.svelte` (colección create/edit) y `GlobalView.svelte` (globals): el form usa `draft` como `data`/`siblingData` (equivalente a store plano)
- [x] Opciones admin aplicadas: `placeholder`, `rows`, `readOnly`, `disabled` (via writeProtected/access/readOnly), `description`, `hidden`, `condition`, `maxLength`
- [x] **Renderizador recursivo:** `FieldRenderer.svelte` (evalúa `condition` y valida por path; despacha por tipo, incl. `array`) + `ArrayEditor.svelte` (motor de filas: añadir/quitar/duplicar/reordenar/colapsar, `_key` efímera). `DocForm` y `GlobalView` ya usan `FieldRenderer`, no if/else planos.
- [x] `admin.position?: 'main' | 'sidebar'` tipado, validado, serializado y aplicado a los campos raíz de `DocForm` (`../../admin-panel/field-sidebar/`, `test/astro/ssr/admin-field-sidebar-test.spec.ts`).
- [ ] ⚠️ Opciones de layout `width`, `style`, `className` — requieren renderizado de filas/columnas.

## Fase 4 — Condition (R4) — ✅ plano + anidado

- [x] `condition` serializada en `form-meta`/página global; rehidratada y evaluada reactivamente en `DocForm`/`GlobalView` con `draft` como `data`/`siblingData`
- [x] Los campos ocultos no se envían en el body (server no los valida; se conserva el valor previo en update)
- [x] `siblingData`/`data` por contexto anidado (path): `evalFieldCondition(field, root, sibling, operation, path)` en `FieldRenderer`; el server evalúa por path en `validateFieldsData`/`collectErrors`

## Fase 5 — Validate (R5) — ✅ plano

- [x] Validación default por tipo: `text`/`textarea` (required → minLength → maxLength) en `src/lib/validation.ts`
- [x] `validate` custom en cliente (onChange/submit) y server (create/update/globals) con `event`
- [x] Server = fuente de verdad: `validateFieldsData` en POST/PATCH/PUT de `/api/*`; en create, los campos ausentes solo fallan por `required` (los ocultos por `condition` no se envían)
- [x] Server evalúa `condition` en `validateFieldsData` (salta campos ocultos); PATCH/PUT pasan el contexto fusionado (doc existente + patch) para evaluar condiciones sobre hermanos no tocados

## Fase 6 — defaultValue (R6) — ✅ plano

- [x] Estático y función `({ user, locale, req })` aplicados en `create` (`applyFieldDefaults` en POST)
- [x] Prefill del form en cliente (create en `DocForm`; valor vacío en `GlobalView`)
- [x] Función serializada (`{ __flexicmsFn }`) y rehidratada en el cliente

## Fase 7 — Hooks y access (R7) — COMPLETADA

- [x] Firmas tipadas en `FieldBase`
- [x] Ejecución de hooks en create/update/read — `src/lib/hooks/fields.ts` (`runFieldHooks`, recorrido recursivo de contenedores) invocado desde `src/lib/local-api/operations.ts` en los pipelines de colección y global; verificado con `scripts/field-hooks-test.ts` (29/29) y `scripts/hooks-overview-test.ts` (26/26)
- [x] `access` field-level: enforcement server-side en `/api/*` (`src/lib/access/`, ver `../access-control/`)
- [x] `access` field-level **recursivo** en `group`/`array`/`blocks`/layouts, con decisión por fila (`../access-control/spec.md` E5–E7)
- [x] `access` field-level y su efecto en el Admin: `buildFormMeta` evalúa los flags en todos los niveles (con el doc en edición para el `siblingData`) y los editores anidados ocultan/deshabilitan vía `src/lib/admin/field-access.ts`; el listado aplica `stripFieldAccess` a las filas y excluye columnas denegadas (R7.3, E8)
- [x] `beforeDuplicate` per-field: alcanzable desde la Local API con `flexicms.duplicate` y desde `create` con `duplicateFromID` (`../local-api/tasks.md` Fase 11)

> **Resuelto:** `beforeDuplicate` accesible desde la Local API. El enforcement server-side de `access` (incluido el caso anidado) y su reflejo en el Admin están implementados.

## Fase 8 — Implementación per-field (roadmap, specs en R10)

Cada campo tiene su propia spec/plan/tasks en `specs/fields/<campo>/`. Orden orientativo (depende de la Fase UI y de prioridades del usuario):

- [x] **Oleada A (scalares):** `text` (banco de pruebas) → `checkbox`, `number`, `date`, `email`, `radio`, `select`, `code`, `json` — **✅ casi completo (2026-09-19)**: los 5 escalares nuevos (email, radio, select con `hasMany`, code, json) implementados con validación server/cliente, casting, adaptadores y UI dedicada; `checkbox`/`number`/`date` pulidos (required/min/max/step). Pendientes: `select.isSearchable` (UI) y `number.hasMany` (oleada transversal de hasMany).
- [ ] **Oleada B (compuestos):** `relationship`, `upload`; `array`, `group` y el núcleo de `blocks` **✅ completados (2026-09-19)**. Pendientes: `relationship` y `upload`; `blocks` conserva la integración futura con `richText`.
- [x] **Oleada C (layout):** `row`, `collapsible`, `tabs` y `ui` — **✅ completados (2026-09-27)**: los cuatro contenedores presentacionales se renderizan; `ui` es solo-presentación (sin draft ni body) con saneado por allowlist. `group` **✅ completado** y sirve como contenedor anidado.
- [ ] **⭐ Blocks (prioritario, usuario 2026-09-18):** `blocks` **✅ núcleo (2026-09-19)**; `richText` **✅ editor + persistencia (2026-09-30)**, falta el nodo `block` embebido — roadmap propio en `../blocks/plan.md`
- [ ] **Nativos/dependientes:** `point` (geo queries), `relationship`/`upload` pendientes. `slug` **✅ implementado (2026-09-27)**, `join` **✅ (2026-09-21)**, `default-fields` parcial (id/timestamps + reservados ✅; trash/drafts ❌)

> Los campos presentacionales y `blocks` comparten el renderizador anidado de campos (Fase 3 UI). `localized`, `admin.components.*` y `virtual` son transversales y quedan bloqueados por sus capas; los `hooks` están implementados (Fase 7).

## Notas de verificación

- `GET /api/posts` sigue funcionando tras el renombrado y los tipos nuevos.
- El Admin renderiza globals y documentos con campos tipados (placeholder, readOnly, condition).
- Ninguna prop no serializable llega al cliente (assert en desarrollo).
- `pnpm test:fields:option2` cubre la Opción 2 (`slug`, `ui`, nombres reservados y tipos de override).
- `pnpm test:access` cubre el field access recursivo (server + meta del Admin), incluido el caso por fila.
- `pnpm typecheck` sin errores.
