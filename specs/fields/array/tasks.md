# Tasks Array Field — FlexiCMS

Checklist de ejecución. Ver `plan.md` para el enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-12-20
- **Estado:** Implementado y verificado (Fases 1–5 y regresión de arrays vacíos). Comparte el motor de filas con `blocks`.

## Fase 1 — Tipos y config (requiere common Fase 1)

- [x] `ArrayField` en la unión (`src/lib/flexi/types.ts`)
- [x] `fields` requerido; `minRows`/`maxRows`/`labels`/`defaultValue`/`admin.addRowLabel`
- [x] `validateConfig`: `fields` no vacío, `minRows <= maxRows`
- [x] Persistencia JSONB (postgres) / array (mongo); casting de filas
- [x] PostgreSQL serializa por tipo de columna los arrays JSONB (incluido `[]`) sin alterar los arrays SQL

## Fase 2 — Renderizador anidado (requiere common Fase 3, compartido con blocks)

- [x] `FieldWrapper` recursivo con path por fila (`gallery.0.url`) — `FieldRenderer.svelte`
- [x] Clave estable de fila para el render (id persistido + `_key` efímera en cliente)
- [x] `id` persistido por fila (UUID) con generación/estabilidad/deduplicación en servidor y Admin — `test/core/unit/row-ids.unit.spec.ts`, `test/core/integration/row-ids.int.spec.ts`

## Fase 3 — Validación

- [x] required + minRows/maxRows (server `validation.ts` + cliente `collectErrors`)
- [x] Validación anidada de cada fila (path `gallery.0.url`)

## Fase 4 — Editor de filas (UI compartida con blocks)

- [x] Añadir/quitar/duplicar filas — `ArrayEditor.svelte`
- [x] Reordenar (`isSortable`), colapsar (`initCollapsed` para filas existentes e `insertCollapsed` para altas nuevas; default `false`)
- [x] Labels singular/plural y `addRowLabel`
- [x] `admin.rowLabel`: label de fila por nombre de campo o función serializada `(row, index) => string`; serialización en `toClientField` (tipo `condition`/`validate`), copia en `FormFieldMeta.rowLabel`, resolución + fallback en `ArrayEditor.svelte` (`rowLabelFor`), demo en `flexicms.config.ts` (gallery → `rowLabel: "alt"`)

## Fase 5 — Verificación

- [x] `GET /api/posts` devuelve `gallery` como array de objetos (round-trip POST/PATCH verificado)
- [x] Guardar violando min/max devuelve error (`El campo Galería debe tener al menos 1 filas`)
- [x] Validación anidada (un campo required de la fila bloquea el save)
- [x] `test/fields/oleada-array-check.int.spec.ts` — asserts del pipeline (config/sanitize/casting/validación/cliente)
- [x] Round-trip JSONB de `[]`, preservando también `TEXT[]` — `test/versions/versions-adapter.int.spec.ts`; normalización de `{}` legado al leer — `test/core/integration/versions-drafts-test.int.spec.ts`
