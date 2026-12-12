# Plan List View de Colección (tabla) — FlexiCMS

Análisis de la implementación actual frente al contrato (`spec.md`) y enfoque para completar las brechas.

- **Última actualización:** 2026-12-09
- **Estado:** completado (Fases 1–9 + ajuste R5.4).

## Estado actual (implementado)

- `CollectionView.svelte` renderiza una tabla con columnas configurables, celdas por tipo, acciones y paginación.
- Las celdas sin valor muestran `<No {label}>`; con Drafts, el listado inicial SSR y las recargas muestran el snapshot más reciente, incluido Autosave.
- La página Astro pasa fields, columnas, títulos relacionados, la página inicial y el límite desde la configuración y la URL.
- El listado soporta selección y borrado individual/en lote, duplicado, deep-link de paginación y persistencia de columnas.
- Endpoints de listado:
  - `GET /api/[col]` con `sort`/`limit`/`page`/`where`/`select`/`depth` y populate de relaciones (default depth). La respuesta incluye meta de paginación: `totalDocs`, `limit`, `totalPages`, `page`, `hasPrevPage`, `hasNextPage`, `prevPage`, `nextPage`.
  - `DELETE /api/[col]/[id]` (individual).
  - `DELETE /api/[col]?where=…` (batch, actualiza/borra por `where`).
- La API ya expone `duplicate` (`POST /api/[col]/[id]/duplicate`, G4) y la ruta de edición `/admin/c/[collection]/[id]` ya no es un placeholder: la implementa `../collection-form/`.
- Tipos existentes: `CollectionField` (`name/type/required/unique/relationTo/hasMany/…`); `admin.useAsTitle` y `admin.defaultColumns` existen en `Collection.admin` (G1), con fallback a `id` + 3 columnas.
- Adapter `postgres` genera id uuid si no se envía (`create`), salvo `idType: 'serial'`. O sea: duplicar = `create` sin `id` (o con uno nuevo si uuid explícito).

## Estado frente al contrato

Las brechas G1–G9 están resueltas. La vista de listado, configuración de columnas, acciones, responsive y paginación están implementadas y verificadas.

## Implementación realizada

- **G1**: ampliar `Collection` en `src/lib/flexi/types.ts` con `admin?: { useAsTitle?: string; defaultColumns?: string[] }`; validar referencia de campos en `config-helpers.ts`.
- **G2**: refactor de `CollectionView.svelte` → recibe `fields` (name/type/label/unique/relationTo/hasMany), `useAsTitle`, `defaultColumns` (resuelto en la página con fallback id + 3) y `relatedUseAsTitle` (mapa `slug → useAsTitle` por colección relacionada). Render `<table>`, celda de la primera columna visible como enlace a `/admin/c/{col}/{id}`, y `renderCell` según tipo (relation usa el mapa de títulos).
- **G3**: panel "Columnas" dentro de `CollectionView` (o componente `ColumnsPanel.svelte`): checkboxes + flechas ↑/↓ + drag & drop; persistencia con clave `flexicms-admin-columns-{slug}`; mínimo 1 visible.
- **G4**: nuevo `src/pages/api/[col]/[id]/duplicate.ts` (`POST`): `get` → copia sin `id` (nuevo uuid via `randomUUID` o default del adapter) → aplicar sufijo ` (Duplicated)` con reintento ` (Duplicated N)` (max 10) a campos `slug`/`unique`/`useAsTitle` → `findInvalidRelations` → `create` → `201 { message, doc }`; colisión persistente → `409`.
- **G5**: columna de acciones (Duplicar / Eliminar) y checkbox de selección (fila + cabecera select-all) + botón "Eliminar seleccionados" usando `DELETE /api/[col]?where[id][in]=…` con `confirm()` y recarga.
- **G6**: placeholder `src/pages/admin/c/[collection]/[id].astro` dentro del `AdminLayout` ("edición no implementada").
- **G7**: estilos scoped con `--admin-*`; `overflow-x` en `.admin-table-*` para móvil.
- **G8**: `CollectionView.svelte` añade props `page`, `totalPages`, `totalDocs`, `hasPrevPage`, `hasNextPage` que la página Astro lee del query string y pasa al componente. La versión inicial de la barra de paginación (prev/next + números + "Mostrando X–Y de Z") fue sustituida por el rediseño de G9; se mantiene la actualización de URL con `history.replaceState`, la recarga con `?page=N&limit=M`, el clamp a la última página tras eliminar y la limpieza de selección al paginar. Decisión: query param en vez de segmento de ruta para evitar colisión con `/admin/c/[collection]/[id]`.
- **Ajuste R2.3/R2.5**: `formatCollectionCellValue()` representa los valores ausentes como `<No {label}>`, preservando `false`/`0`. `listCollection(..., { draft: true })` aplica `latestVersionSnapshot()` antes de poblar relaciones; Astro activa esa lectura solo con Drafts, y `CollectionView.load()` manda `draft=true` en refrescos.
- **G9**: rediseño de la paginación al estilo Payload. La navegación (iconos anterior/siguiente + números) queda a la izquierda y solo se renderiza con `totalPages > 1`; el resumen `X-Y of Z` y el selector `Per Page` quedan a la derecha, alineados a la derecha aunque no haya navegación. `limit` pasa a ser estado (`initialLimit` desde SSR) y se refleja en `?limit=`; la página Astro valida el valor contra `PER_PAGE_OPTIONS` (`5/10/25/50/100`). El selector es `PerPageSelect.svelte`, basado en `@floating-ui/dom` (`computePosition` + `autoUpdate` + `offset`/`flip`/`shift`), accesible por teclado y cierre por click externo/Escape.
- **Ajuste R5.4**: si el borrado incluye al usuario de la sesión activa, la vista redirige a `/admin/logout` en lugar de recargar. La página SSR pasa `currentUserId={String(user?.id ?? '')}` a `CollectionView.svelte`, que comprueba los ids eliminados (individual, lote — combinando ids pedidos y `docs` de la respuesta — y vaciar papelera) con `deletedOwnUser()`. `/admin/logout` limpia la cookie y las sesiones del adapter y lleva al login, así que no hace falta lógica extra de sesión.

## Verificación

- Tabla, columnas, acciones de borrado/duplicado y paginación verificadas.
- Paginación estilo Payload verificada en SSR con `?limit=5` (navegación + `1-5 of 9`) y `?limit=100` (sin navegación, solo bloque derecho), además de `pnpm typecheck`, `pnpm build` y `pnpm test:ssr`. QA visual con Chrome headless a 1400×900: bloques alineados a izquierda/derecha, panel flotante bajo `Per Page` y cambio a 100 filas sin navegación.
- Persistencia de columnas tras recargar.
- Responsive y navegación a la vista de documento comprobados.

## Riesgos

- **Regresión en unique al duplicar**: la copia sin sufijo viola índices `unique`. Mitigado con la regla slug/unique/useAsTitle + reintento; verificar con un campo único real.
- **Populate de relaciones**: el título de relación depende de que la API devuelva el objeto poblado (depth default). Con `maxDepth: 0` o relación inválida debe caer al id.
- **Html drag & drop**: accesibilidad limitada; por eso se implementan también flechas ↑/↓.
- **`localStorage`**: clave por colección (`flexicms-admin-columns-{slug}`) para no mezclar configuraciones.
- **Paginación**: clamp a última página tras borrado y limpieza de selección al cambiar de página. Query param `page` en vez de segmento de ruta para evitar colisión con `/admin/c/[collection]/[id]` (R6). `history.replaceState` en vez de `pushState` para no ensuciar el historial.
- **Fuente única de datos**: fields/`useAsTitle`/`defaultColumns`/mapa de títulos se derivan de `flexicms.config` en la página Astro; el componente Svelte nunca importa el config.
