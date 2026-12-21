# Tasks Blocks Field — FlexiCMS

Checklist de ejecución. Ver `plan.md` para el enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-12-20
- **Estado:** Núcleo implementado y verificado (Fases 1–5 y 7, incluida persistencia de arrays vacíos) y Fase 6 resuelta desde `../rich-text/` (G6: nodo `block` embebido, 2026-12-16). Pendiente: validación manual de la UI.

## Fase 1 — Tipos y config (requiere common Fase 1)

- [x] `Block` (slug, fields, labels, admin.disableBlockName/group/initCollapsed, dbName) tipado
- [x] `BlocksField` en la unión (blocks, minRows, maxRows, labels, defaultValue, admin.initCollapsed/insertCollapsed/isSortable, blockReferences, filterOptions)
- [x] `validateConfig`: `blocks` no vacío salvo `blockReferences`; slugs únicos; `minRows <= maxRows`; `blockReferences` no modificables en la colección (XOR blocks/blockReferences, slugs globales existen en `FlexiCmsConfig.blocks`)
- [x] Casting/persistencia: array JSONB (postgres) / `{}` (mongo) con `blockType` + `blockName` (preserva ambos, filtra `_key`/extras); `unique` anidado como aviso (no error)
- [x] `id` persistido por bloque (UUID) generado/preservado en servidor y Admin, con deduplicación y regeneración en duplicar/pegar — `test/core/unit/row-ids.unit.spec.ts`, `test/core/integration/row-ids.int.spec.ts`

## Fase 2 — Renderizador anidado de campos (requiere common Fase 3)

- [x] `FieldWrapper` recursivo (path por bloque: `layout.0.text`) — reutiliza `FieldRenderer`
- [x] Render de cada bloque según su esquema (`BlockEditor.svelte` + rama `blocks` en `FieldRenderer`)

## Fase 3 — Validación

- [x] required + minRows/maxRows
- [x] `blockType` ∈ slugs disponibles
- [x] Validación anidada de los `fields` del bloque (mismo pipeline que top-level, por path)
- [x] `filterOptions` → listo de slugs permitidos; error al guardar si no aplica (servidor `validateFieldsData` + cliente `collectErrors`)

## Fase 4 — Editor de bloques (UI, requiere Fase 2)

- [x] Lista de bloques reordenable (`isSortable`) — vía botones ↑/↓ (pendiente drag&drop nativo)
- [x] Drawer "Add block" con agrupación por `admin.group` (pendiente búsqueda)
- [x] Collapsible por bloque: colapsables con label (singular), `blockName` editable en el header del bloque (oculto si `disableBlockName`; ancho auto con `field-sizing`)
- [x] Duplicar (in-place) y quitar bloques
- [x] `initCollapsed` (default `false`) para bloques existentes y `insertCollapsed` (default `false`) para altas nuevas; `block.admin.initCollapsed` como override solo de init — `miniCollapsed` queda como alias de `initCollapsed`
- [ ] Validación manual en navegador (pantalla Admin de posts/pages)

## Fase 5 — blockReferences y filterOptions avanzados

- [x] Resolución global de bloques (`FlexiCmsConfig.blocks`, definidos una vez en config; `resolveBlocks` cae a locales si falla la global)
- [x] `filterOptions` con reevaluación reactiva al cambiar `data`/`siblingData` (derived en `BlockEditor`; rehidratación de la función serializada)

## Fase 6 — richText (con `../rich-text/`)

- [x] Nodo `block` embebido en el editor reutilizando el render de bloques ✅ (2026-12-16, cerrado desde `../rich-text/` Fase 4/G6)

## Fase 7 — Verificación

- [x] Crear página/post con mix de bloques, reordenar, duplicar y persistir — `test/fields/oleada-blocks-check.int.spec.ts` (unit) + round-trip POST/GET en dev
- [x] Campo ausente/null inicia como `[]`; PostgreSQL conserva `[]` en JSONB al crear/actualizar y la API normaliza `{}` legado — `test/core/integration/versions-drafts-test.int.spec.ts`, `test/versions/versions-adapter.int.spec.ts`
- [x] `GET /api/posts` devuelve `layout` con `blockType` por ítem
- [x] Error claro al violar min/max rows o usar blockType no permitido
- [x] `filterOptions` oculta bloques del drawer y falla al guardar (400 `"no permitido según filterOptions"`) si un bloque presente no aplica
- [x] `admin.initCollapsed` muestra los bloques existentes colapsados al entrar (default) e `admin.insertCollapsed` decide el estado de los nuevos al insertar
- [x] `pnpm typecheck` + `test/fields/oleada-array-check.int.spec.ts` (regresión) en verde
