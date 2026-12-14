# Plan Árbol en el listado de colección — FlexiCMS

Análisis de brechas frente al contrato (`spec.md`) y enfoque de implementación.

- **Última actualización:** 2026-12-14
- **Estado:** completado (Fases 1–5; 2026-12-14).

## Estado actual (implementado)

- `Collection.admin.tree` tipado y validado (`parentField`, `field?`, `sortField` obligatorio coherente con `defaultSort`); `packages/core/src/admin/collection-tree.ts` expone `computeTreeLevels`, `loadTreeLevels`, `formatTreeCell`, `resolveTreeField` e `isTreeSortActive` (subpath `@flexicms/core/admin/collection-tree`).
- La página `admin/c/[collection].astro` usa `isTreeSortActive(coll, sortRaw)` y pasa `treeField`/`treeLevels` al listado; `GET /api/[col]?tree=true` devuelve los niveles con la misma regla.
- `CollectionView.svelte` prefija la celda resuelta con `— ` por nivel (nivel 0 sin guiones) y pide `tree=true` en recargas; sin sort explícito, sin fetch inicial.
- `POST /api/admin/relationship-field/options` devuelve `treeLevels` para la colección destino cuando su árbol está activo; `RelationshipField.svelte` los aplica solo a las opciones del picker (tags sin prefijo).
- `product_categories` usa `tree: { parentField: 'parent', field: 'title', sortField: 'order' }`.

## Brechas detectadas (cerradas)

- `Collection.admin` no expone `tree`; `validateConfig` no valida opciones de jerarquía.
- No existe helper para calcular niveles a partir de un campo `parent` self-referencial, ni forma de pidérselos al servidor desde el listado.
- `CollectionView.svelte.renderCell()` devuelve strings planos; no hay componente `Cell` (fuera de scope en `fields/common`) ni `rowData` con ancestros.
- La página SSR (`admin/c/[collection].astro`) ya provee `initialDocs` pero no información de jerarquía; `load()` en cliente solo pide docs.
- `GET /api/[col]` no tiene parámetro `tree` ni campo `treeLevels` en la respuesta.

## Enfoque

1. **Tipado/validación (R1)**: `admin.tree?: { parentField: string; field?: string }` en `packages/core/src/flexi/types.ts`; validación en `config-helpers.ts` reutilizando el criterio de `useAsTitle`/`defaultColumns` y comprobando que `parentField` es un relationship singular hacia la propia colección.
2. **Helper compartido (R2)**: módulo puro en `@flexicms/core/admin/collection-tree.ts` con `computeTreeLevels()` y `loadTreeLevels()` (find `select` de `id` + padre, `limit: 0`, `joins: false`, access como el listado). Un único cálculo para SSR y REST.
3. **SSR (R2.3)**: `[collection].astro` calcula `treeActive = !initialSort` y, si aplica, `initialTreeLevels`; los pasa como props.
4. **REST (R2.4)**: `[col].ts` añade `treeLevels` a la respuesta solo con `?tree=true` y `admin.tree` presente.
5. **Render (R3)**: `CollectionView.svelte` resuelve columna destino, antepen prefijo en `renderCell()` y pide `tree=true` en `load()` cuando está activo. Sin sort explícito, sin fetch inicial y sin parpadeo.
6. **Ejemplo y verificación (R4)**: `product_categories` con `admin.tree`; tests unitarios del helper puro y del render/SSR; typecheck y build.
7. **Activación estricta y picker (R5/R6)**: `tree.sortField` obligatorio validado contra `defaultSort`, helper `isTreeSortActive` compartido, y niveles en el endpoint de opciones de relationship + prefijo en `RelationshipField`.

## Decisiones documentadas

- No se implementa `admin.components.Cell`: es un feature mayor fuera de scope (`fields/common`), y el nivel no se puede resolver en cliente con los datos de la fila (paginación + depth limitado).
- Nivel 0 sin guion; prefijo `'— '` fijo.
- El prefijo se aplica aunque la columna destino sea la del enlace (el string del enlace incluye el guion).
- `?sort=` explícito desactiva el modo árbol, igual que desactiva el drag manual en `orderable` (O6.5); cambiar `defaultSort` a otro campo también lo desactiva y, al estar `sortField` validado en config, el error aparece antes de arrancar.
- Todo este bloque (campo `order`, hooks/backfill, join y opción `tree`) está pensado para migrarse a un plugin `hierarchical-tree` en el futuro; la opción `admin.tree` del core es el contrato estable al que apuntaría ese plugin.
