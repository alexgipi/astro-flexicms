# Tasks Árbol en el listado de colección — FlexiCMS

Checklist de ejecución por fases. El estado se resume en `plan.md`; ambos documentos deben coincidir.

- **Estado:** completado (Fases 1–5; 2026-12-14).

## Fase 1 — Contrato y helper

- [x] Tipar `Collection.admin.tree` (`parentField`, `field?`, `sortField`).
- [x] Validar `parentField` (relationship/upload singular hacia la propia colección), `field` (campo top-level) y `sortField` (coincide con el campo principal de `defaultSort`).
- [x] Helper puro `computeTreeLevels()` con padres huérfanos y ciclos → nivel 0.
- [x] Helper `loadTreeLevels()` con `select` de `id` + padre, `limit: 0`, `joins: false`, access como el listado.

## Fase 2 — Servidor

- [x] SSR: `initialTreeLevels` y `treeActive` en `admin/c/[collection].astro` (sin sort explícito).
- [x] REST: `?tree=true` añade `treeLevels` a la respuesta de `GET /api/[col]`.

## Fase 3 — Cliente y ejemplo

- [x] `CollectionView.svelte`: columna destino (`field` → `useAsTitle` → primera visible), prefijo en `renderCell()`, `tree=true` en `load()` y sin fetch inicial.
- [x] `templates/basic/src/collections/product_categories.ts`: `admin.tree = { parentField: 'parent', field: 'title', sortField: 'order' }`.

## Fase 4 — Verificación

- [x] Tests del helper (niveles, ciclos, huérfanos) y del contrato REST/SSR.
- [x] Typecheck de `@flexicms/core`, `@flexicms/astro` y `templates/basic`; suite de la spec en verde.
- [x] Sin regresión en `collection-list` / `collection-list-server-data`.

## Fase 5 — Activación estricta y dropdown de relationship

- [x] `isTreeSortActive()` compartido entre SSR, REST y endpoint de opciones de relationship.
- [x] `POST /api/admin/relationship-field/options` devuelve `treeLevels` solo con árbol activo y sin `sortOptions` propio.
- [x] `RelationshipField.svelte` aplica los guiones a las opciones del picker; tags seleccionados sin prefijo.
- [x] Tests de validación de `sortField`, activación por sort y dropdown (`collection-tree.unit.spec.ts`, `astro/ssr/collection-tree.spec.ts`).

## Referencia de implementación

- Código: `packages/core/src/admin/collection-tree.ts`, `packages/core/src/flexi/types.ts`, `packages/core/src/flexi/config-helpers.ts`, `packages/astro/src/pages/admin/c/[collection].astro`, `packages/astro/src/pages/api/[col].ts`, `packages/astro/src/pages/api/admin/relationship-field/options.ts`, `packages/astro/src/components/admin/CollectionView.svelte`, `packages/astro/src/components/admin/RelationshipField.svelte`.
- Evidencia: tests bajo `test/astro/` y `test/core/unit/`.
