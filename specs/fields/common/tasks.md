# Tasks Fields (Common) — FlexiCMS

Checklist de ejecución. Ver `plan.md` para el enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-09-19
- **Estado:** Fases 0-6 completadas para campos planos y **anidados** (`array`); el renderizador recursivo (`FieldRenderer`/`ArrayEditor`) ya existe y se comparte con `blocks`. Pendiente: opciones de layout (`row`, `tabs`, `group`, etc.).

## Fase 0 — Renombrado de tipos (bloqueante)

`image → upload`, `relation → relationship`, `boolean → checkbox`, `datetime → date` en:

- [x] `src/lib/flexi/types.ts` (`FieldType`, `CollectionField`)
- [x] `src/lib/flexi/config-helpers.ts` (reglas de `relationship`)
- [x] `src/lib/flexi/index.ts` (re-export, si aplica)
- [x] `src/lib/casting.ts` (casos `upload`/`checkbox`/`date`/`relationship`)
- [x] `src/lib/populate.ts`, `src/lib/nested-where.ts`, `src/lib/collections.ts` (`type === 'relationship'`)
- [x] `src/lib/db/postgres.ts` y `src/lib/db/mongo.ts` (mapping `upload`, `checkbox`, `date`, `relationship`)
- [x] `src/lib/search.ts`, `src/lib/slug.ts` (flag), `src/lib/auth/{fields,sessions}.ts`, `src/components/admin/{GlobalView,DocForm,CollectionView}.svelte`
- [x] `flexicms.config.ts` (ejemplos `checkbox`, `relationship`, `upload`)
- [x] `specs/queries/depth/spec.md` (ejemplo `type: 'relation'` → `'relationship'`)

## Fase 1 — Modelo de tipos (R1/R2)

- [x] `FieldBase` con opciones comunes + `AdminField` (title: `description`, `condition`, `readOnly`, `hidden`, `disabled`, `width`, `position`, `style`, `className`)
- [x] Unión discriminada `Field` (23 tipos; definidos en `spec.md` R1/R10)
- [x] Opciones admin por tipo: `TextAdminOptions` (`placeholder`, `autoComplete`) y `TextareaAdminOptions` (`placeholder`, `rows`) en `types.ts`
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
- [ ] ⚠️ Opciones de layout `width`, `position`, `style`, `className` — requieren renderizador de filas/columnas (pendiente con `row`/`tabs`/`group`)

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

## Fase 7 — Hooks y access (R7) — PARCIAL

- [ ] Firmas tipadas en `FieldBase`
- [ ] Ejecución de hooks en create/update/read — requiere capa de operaciones
- [x] `access` field-level: enforcement server-side en `/api/*` (`src/lib/access/`, ver `../access-control/`)
- [ ] `access` field-level y su efecto en el Admin (ocultar/readOnly) — requiere Admin Panel

> **Pendiente:** capa de operaciones (hooks) y reflejo visual en el Admin. El enforcement server-side de `access` ya está implementado.

## Fase 8 — Implementación per-field (roadmap, specs en R10)

Cada campo tiene su propia spec/plan/tasks en `specs/fields/<campo>/`. Orden orientativo (depende de la Fase UI y de prioridades del usuario):

- [x] **Oleada A (scalares):** `text` (banco de pruebas) → `checkbox`, `number`, `date`, `email`, `radio`, `select`, `code`, `json` — **✅ casi completo (2026-09-19)**: los 5 escalares nuevos (email, radio, select con `hasMany`, code, json) implementados con validación server/cliente, casting, adaptadores y UI dedicada; `checkbox`/`number`/`date` pulidos (required/min/max/step). Pendientes: `select.isSearchable` (UI) y `number.hasMany` (oleada transversal de hasMany).
- [ ] **Oleada B (compuestos):** `relationship`, `upload`; `array` **✅ completo (2026-09-19)** — tipos/persistencia/casting, `validateConfig`, `FieldRenderer` recursivo, `ArrayEditor` (motor de filas compartido con `blocks`), `Postgres toParam` para JSONB, validación server+cliente por path (`gallery.0.url`), `oleada-array-check.ts` y round-trip POST/PATCH verificado en dev.
- [ ] **Oleada C (layout):** `row`, `collapsible`, `group`, `tabs`, `ui` (requieren renderizador anidado `FieldWrapper`)
- [ ] **⭐ Blocks (prioritario, usuario 2026-09-18):** `blocks` con `richText` integrando bloques; roadmap propio en `../blocks/plan.md`
- [ ] **Nativos/dependientes:** `slug` (dentro de text/UI), `point` (geo queries), `join` (virtual + auth), `default-fields` (parcial)

> Los campos presentacionales y `blocks` comparten el renderizador anidado de campos (Fase 3 UI). Los `hooks`, `localized`, `admin.components.*` y `virtual` son transversales y quedan bloqueados por sus capas.

## Notas de verificación

- `GET /api/posts` sigue funcionando tras el renombrado y los tipos nuevos.
- El Admin renderiza globals y documentos con campos tipados (placeholder, readOnly, condition).
- Ninguna prop no serializable llega al cliente (assert en desarrollo).