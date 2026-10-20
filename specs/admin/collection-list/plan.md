# Plan List View de Colección (tabla) — FlexiCMS

Análisis de la implementación actual frente al contrato (`spec.md`) y enfoque para completar las brechas.

- **Última actualización:** 2026-10-20
- **Estado:** completado (Fases 1–8).

## Estado actual (implementado)

- `CollectionView.svelte` renderiza una tabla con columnas configurables, celdas por tipo, acciones y paginación.
- Las celdas sin valor muestran `<No {label}>`; con Drafts, el listado inicial SSR y las recargas muestran el snapshot más reciente, incluido Autosave.
- La página Astro pasa fields, columnas, títulos relacionados y la página inicial desde la configuración y la URL.
- El listado soporta selección y borrado individual/en lote, duplicado, deep-link de paginación y persistencia de columnas.
- Endpoints de listado:
  - `GET /api/[col]` con `sort`/`limit`/`page`/`where`/`select`/`depth` y populate de relaciones (default depth). La respuesta incluye meta de paginación: `totalDocs`, `limit`, `totalPages`, `page`, `hasPrevPage`, `hasNextPage`, `prevPage`, `nextPage`.
  - `DELETE /api/[col]/[id]` (individual).
  - `DELETE /api/[col]?where=…` (batch, actualiza/borra por `where`).
- La API ya expone `duplicate` (`POST /api/[col]/[id]/duplicate`, G4) y la ruta de edición `/admin/c/[collection]/[id]` ya no es un placeholder: la implementa `../collection-form/`.
- Tipos existentes: `CollectionField` (`name/type/required/unique/relationTo/hasMany/…`); `admin.useAsTitle` y `admin.defaultColumns` existen en `Collection.admin` (G1), con fallback a `id` + 3 columnas.
- Adapter `postgres` genera id uuid si no se envía (`create`), salvo `idType: 'serial'`. O sea: duplicar = `create` sin `id` (o con uno nuevo si uuid explícito).

## Estado frente al contrato

Las brechas G1–G8 están resueltas. La vista de listado, configuración de columnas, acciones, responsive y paginación están implementadas y verificadas.

## Implementación realizada

- **G1**: ampliar `Collection` en `src/lib/flexi/types.ts` con `admin?: { useAsTitle?: string; defaultColumns?: string[] }`; validar referencia de campos en `config-helpers.ts`.
- **G2**: refactor de `CollectionView.svelte` → recibe `fields` (name/type/label/unique/relationTo/hasMany), `useAsTitle`, `defaultColumns` (resuelto en la página con fallback id + 3) y `relatedUseAsTitle` (mapa `slug → useAsTitle` por colección relacionada). Render `<table>`, celda de la primera columna visible como enlace a `/admin/c/{col}/{id}`, y `renderCell` según tipo (relation usa el mapa de títulos).
- **G3**: panel "Columnas" dentro de `CollectionView` (o componente `ColumnsPanel.svelte`): checkboxes + flechas ↑/↓ + drag & drop; persistencia con clave `flexicms-admin-columns-{slug}`; mínimo 1 visible.
- **G4**: nuevo `src/pages/api/[col]/[id]/duplicate.ts` (`POST`): `get` → copia sin `id` (nuevo uuid via `randomUUID` o default del adapter) → aplicar sufijo ` (Duplicated)` con reintento ` (Duplicated N)` (max 10) a campos `slug`/`unique`/`useAsTitle` → `findInvalidRelations` → `create` → `201 { message, doc }`; colisión persistente → `409`.
- **G5**: columna de acciones (Duplicar / Eliminar) y checkbox de selección (fila + cabecera select-all) + botón "Eliminar seleccionados" usando `DELETE /api/[col]?where[id][in]=…` con `confirm()` y recarga.
- **G6**: placeholder `src/pages/admin/c/[collection]/[id].astro` dentro del `AdminLayout` ("edición no implementada").
- **G7**: estilos scoped con `--admin-*`; `overflow-x` en `.admin-table-*` para móvil.
- **G8**: `CollectionView.svelte` añade props `page`, `totalPages`, `totalDocs`, `hasPrevPage`, `hasNextPage` que la página Astro lee del query string y pasa al componente. El componente renderiza controles de paginación (prev/next + números + "Mostrando X–Y de Z") al pie de la tabla; al navegar, actualiza la URL con `history.replaceState` y vuelve a llamar a la API con `?page=N&limit=10`. Tras eliminar, si `page > totalPages` retrocede a la última página; al cambiar de página, limpia la selección en lote. Decisión: query param en vez de segmento de ruta para evitar colisión con `/admin/c/[collection]/[id]`.
- **Ajuste R2.3/R2.5**: `formatCollectionCellValue()` representa los valores ausentes como `<No {label}>`, preservando `false`/`0`. `listCollection(..., { draft: true })` aplica `latestVersionSnapshot()` antes de poblar relaciones; Astro activa esa lectura solo con Drafts, y `CollectionView.load()` manda `draft=true` en refrescos.

## Verificación

- Tabla, columnas, acciones de borrado/duplicado y paginación verificadas.
- Persistencia de columnas tras recargar.
- Responsive y navegación a la vista de documento comprobados.

## Riesgos

- **Regresión en unique al duplicar**: la copia sin sufijo viola índices `unique`. Mitigado con la regla slug/unique/useAsTitle + reintento; verificar con un campo único real.
- **Populate de relaciones**: el título de relación depende de que la API devuelva el objeto poblado (depth default). Con `maxDepth: 0` o relación inválida debe caer al id.
- **Html drag & drop**: accesibilidad limitada; por eso se implementan también flechas ↑/↓.
- **`localStorage`**: clave por colección (`flexicms-admin-columns-{slug}`) para no mezclar configuraciones.
- **Paginación**: clamp a última página tras borrado y limpieza de selección al cambiar de página. Query param `page` en vez de segmento de ruta para evitar colisión con `/admin/c/[collection]/[id]` (R6). `history.replaceState` en vez de `pushState` para no ensuciar el historial.
- **Fuente única de datos**: fields/`useAsTitle`/`defaultColumns`/mapa de títulos se derivan de `flexicms.config` en la página Astro; el componente Svelte nunca importa el config.
