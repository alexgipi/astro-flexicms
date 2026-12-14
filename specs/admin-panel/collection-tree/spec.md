# Spec Árbol en el listado de colección (guiones por nivel) — FlexiCMS

- **Referencia:** List View jerárquico de Payload (inspiración visual; nomenclatura y arquitectura FlexiCMS). Contratos propios: [`../collection-list/spec.md`](../collection-list/spec.md) y [`../collection-list-server-data/spec.md`](../collection-list-server-data/spec.md).
- **Ámbito:** mostrar la profundidad de cada documento en la tabla del Admin mediante un prefijo de guiones (`—`, `__`… por nivel), para colecciones con una relación self-referencial (`parent`).
- **Última actualización:** 2026-12-14
- **Estado:** ✅ Implementado y verificado (2026-12-14; ver `tasks.md` F1–F4)
- **Relacionado:** [`../../../docs/configuration/collections.md`](../../../docs/configuration/collections.md) (`admin.useAsTitle`, `admin.defaultColumns`), [`../../fields/common/spec.md`](../../fields/common/spec.md) (`admin.components.*` fuera de scope).

## Contexto y decisiones

`CollectionView.svelte` renderiza cada celda como un string (`renderCell()`, `packages/astro/src/components/admin/CollectionView.svelte`), no como un componente por celda: `admin.components.Cell` está explícitamente fuera de scope (`fields/common/spec.md`, decisión 2026-09-18). Hoy solo existen `Field`/`beforeInput`/`afterInput`, y únicamente en el Edit View. No hay, por tanto, un `rowData` con el documento completo ni un `Cell` donde calcular la jerarquía en cliente.

Además, la tabla está paginada: los ancestros de una fila pueden no estar en la página cargada, y la relación `parent` se popula solo hasta `depth` (2 por defecto). Calcular el nivel en el navegador exigiría consultas N+1 y produciría un parpadeo (la celda se pinta antes de llegar la respuesta).

Decisiones de FlexiCMS:

1. El nivel se calcula **en servidor**, en la misma fase SSR que ya provee los datos de la tabla (`collection-list-server-data` R3), con una consulta ligera (`id` + campo padre) de toda la colección. El HTML inicial llega con los guiones ya pintados: **cero fetch y cero loading en cliente**.
2. El prefijo se aplica a una columna concreta: `admin.tree.field`; si no se declara, a `admin.useAsTitle`; si no hay `useAsTitle`, a la primera columna visible.
3. Cada nivel añade un guion (`'— '`), el nivel 0 (raíces) no lleva prefijo. El prefijo forma parte del string de la celda, así que conserva el enlace de la primera columna (R2.2 de `collection-list`) y sobrevive al reordenado de columnas del usuario.
4. Solo se aplica cuando **no hay un `sort` explícito** en la URL y el `defaultSort` de la colección sigue siendo el declarado en `tree.sortField`; con otro orden, las filas no forman un árbol visual y los guiones se desactivan (mismo criterio que O6.5 de `orderable` para el drag manual). La validación de config exige la coincidencia desde el arranque.
5. `admin.tree` es una opción por colección, con `parentField` obligatorio (relationship singular hacia la propia colección) y `field` opcional. Sin la opción, el Admin no cambia.
6. Las recargas de la tabla (`CollectionView.load()`) piden los niveles al servidor en la misma respuesta (`?tree=true` en `GET /api/{col}`), de modo que no hay salto tras paginar/buscar/duplicar.

## Requisitos

### R1 — Configuración y validación

- **R1.1** `Collection.admin.tree?: { parentField: string; field?: string; sortField: string }`. `sortField` es obligatorio y debe coincidir con el campo principal de `collection.defaultSort`; si no, error de validación de config (fail-fast).
- **R1.2** `parentField` debe nombrar un campo `relationship`/`upload` **singular** de la colección cuyo `relationTo` incluya el propio slug (self-referencial). De lo contrario, error de validación de config.
- **R1.3** `field`, si se declara, debe nombrar un campo top-level de la colección (mismo criterio que `useAsTitle`/`defaultColumns`).
- **R1.4** Una colección sin `admin.tree` no sufre cambios de comportamiento ni de respuesta API.

### R2 — Cálculo de niveles en servidor

- **R2.1** Helper puro `computeTreeLevels(nodes, parentField)`: devuelve un mapa `id → nivel` recorriendo la cadena de `parent`; padres ausentes (fuera de la página o borrados) y ciclos se tratan como nivel 0. Debe ser determinista e idempotente.
- **R2.2** Helper de carga: `find` de toda la colección con `select: ['id', parentField]`, `limit: 0`, `depth: 0`, `joins: false`, respetando el mismo access control que el listado (`overrideAccess: false`, `user`). Devuelve el mapa de niveles.
- **R2.3** La página `admin/c/[collection].astro` calcula los niveles solo si `coll.admin.tree` existe y no hay `?sort=` explícito, y pasa `initialTreeLevels` + `treeActive` a `CollectionView.svelte`.
- **R2.4** `GET /api/[col]?tree=true` añade `treeLevels` a la respuesta cuando la colección tiene `admin.tree`; sin el parámetro o sin la opción, la respuesta es idéntica a la actual.

### R3 — Render en la tabla

- **R3.1** `renderCell(name, item)` antepen el prefijo `marker.repeat(level)` al valor de la celda cuando `treeActive`, `name` es la columna destino y `treeLevels[id] > 0`.
- **R3.2** La columna destino se resuelve en servidor con `resolveTreeField()` (`admin.tree.field` → `admin.useAsTitle` → `admin.defaultColumns[0]`) y se pasa como `treeField` a `CollectionView`; cuando el usuario reordena columnas, la comparación sigue siendo por nombre, así que el prefijo acompaña a la columna.
- **R3.3** El prefijo va dentro del texto de la celda: la primera columna visible sigue siendo un enlace a `/admin/c/{collection}/{id}` (R2.2 de `collection-list`).
- **R3.4** `load()` envía `tree=true` cuando el listado está en modo árbol y aplica `treeLevels` a las filas antes de actualizar `items`; `onMount` no hace fetch adicional (SSR-first).
- **R3.5** Con `?sort=` explícito, `treeActive = false`: sin guiones y sin consulta de niveles.

### R4 — Ejemplo en el template

- **R4.1** `templates/basic/src/collections/product_categories.ts` declara `admin.tree = { parentField: 'parent', field: 'title', sortField: 'order' }`, mostrando guiones en la columna título.

### R5 — Activación por sort compartida

- **R5.1** Helper `isTreeSortActive(collection, explicitSort?)`: `true` solo si `admin.tree` existe, no hay sort explícito y el primer campo de `defaultSort` (sin `-`) es `tree.sortField`.
- **R5.2** La página SSR, `GET /api/[col]?tree=true` y el endpoint de opciones de relationship usan el mismo helper; no puede divergir el árbol entre la tabla, las recargas y el picker.

### R6 — Niveles en el dropdown de relationship

- **R6.1** `POST /api/admin/relationship-field/options` incluye `treeLevels` cuando la colección destino tiene un árbol activo según R5 y el field no impone un `sortOptions` propio.
- **R6.2** `RelationshipField.svelte` antepone el prefijo de nivel a los **labels de las opciones del picker**; los tags ya seleccionados se muestran sin prefijo.
- **R6.3** Los niveles se calculan sobre toda la colección (no solo los 40 docs del picker), así que funcionan con búsqueda y paginación del dropdown.

## Definition of Done

- [x] R1: opción `admin.tree` tipada y validada; colecciones sin la opción intactas (`packages/core/src/flexi/types.ts`, `config-helpers.ts`).
- [x] R2: niveles calculados en servidor, deterministas y paginación-safe; SSR y REST `?tree=true` los exponen sin fetch en cliente (`packages/core/src/admin/collection-tree.ts`, `admin/c/[collection].astro`, `api/[col].ts`).
- [x] R3: guiones en la columna resuelta, dentro del enlace, desactivados con sort explícito y presentes tras recargas (`CollectionView.svelte`: `formatCell` + `formatTreeCell`, `load()` con `tree=true`).
- [x] R4: ejemplo de `product_categories` con `field: 'title'` y `sortField: 'order'`.
- [x] R5: activación compartida por `isTreeSortActive`; cambiar `defaultSort` a `createdAt` falla en `validateConfig` y desactiva el árbol en runtime.
- [x] R6: opciones del picker de relationship con guiones; tags seleccionados sin prefijo; `treeLevels` calculados en servidor por el endpoint de opciones.
- [x] Verificación: `test/core/unit/collection-tree.unit.spec.ts` (5), `test/astro/ssr/collection-tree.spec.ts` (2), `test/orderable/product-categories-hierarchy.int.spec.ts`; typecheck de core/astro/template en verde.
