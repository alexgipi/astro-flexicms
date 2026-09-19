# Plan List View de Colección (tabla) — FlexiCMS

Análisis de la implementación actual frente al contrato (`spec.md`) y enfoque para completar las brechas.

- **Última actualización:** 2026-09-11
- **Estado:** sin empezar (listado actual en `CollectionView.svelte` como `<ul>` de `<pre>`).

## Estado actual (implementado)

- `src/components/admin/CollectionView.svelte` (island `client:load` montado en `src/pages/admin/c/[collection].astro`):
  - Carga `GET /api/{slug}` y pinta `items` como `<ul>` con `<pre>{JSON.stringify(item, null, 2)}</pre>`.
  - Formulario de create (solo `title` + slug derivado), mensajes de ok/error.
  - Recibe `slug` y `label`; no conoce los campos ni config de admin.
- La página `c/[collection].astro` solo pasa `slug`/`label` desde `flexicms.config`.
- API existente aprovechable:
  - `GET /api/[col]` con `sort`/`limit`/`page`/`where`/`select`/`depth` y populate de relaciones (default depth). La respuesta incluye meta de paginación: `totalDocs`, `limit`, `totalPages`, `page`, `hasPrevPage`, `hasNextPage`, `prevPage`, `nextPage`.
  - `DELETE /api/[col]/[id]` (individual).
  - `DELETE /api/[col]?where=…` (batch, actualiza/borra por `where`).
  - No existe `duplicate` ni ruta de edición `/admin/c/[collection]/[id]`.
- Tipos existentes: `CollectionField` (`name/type/required/unique/relationTo/hasMany/…`); NO existe `admin.useAsTitle` ni `admin.defaultColumns`.
- Adapter `postgres` genera id uuid si no se envía (`create`), salvo `idType: 'serial'`. O sea: duplicar = `create` sin `id` (o con uno nuevo si uuid explícito).

## Brechas frente al contrato

| # | Brecha | Requisito | Impacto |
| --- | --- | --- | --- |
| G1 | No hay `admin.useAsTitle` / `admin.defaultColumns` en tipos ni validación | R1 | No hay título preferido ni columnas por defecto configurables |
| G2 | Listado como `<pre>`; sin tabla, sin enlace del primer campo, sin render por tipo | R2 | No cumple el contrato visual ni funcional |
| G3 | Sin panel de columnas (ocultar/reordenar/`localStorage`) | R3 | Columnas fijas no configurables |
| G4 | Sin endpoint de duplicado | R4 | No se puede clonar un documento |
| G5 | Solo hay eliminar (vía API batch/individual); sin UI por fila ni en lote | R5 | No hay acciones de borrado en la UI |
| G6 | No existe `/admin/c/[collection]/[id]` | R6 | El enlace del primer campo quedaría roto |
| G7 | Tabla sin estilos ni scroll horizontal | R7 | Insuficiente en móvil |
| G8 | Sin controles de paginación en la UI | R8 | Listado siempre muestra solo la primera página; la API devuelve paginación completa pero no se consume |

## Enfoque de implementación (futuro)

- **G1**: ampliar `Collection` en `src/lib/flexi/types.ts` con `admin?: { useAsTitle?: string; defaultColumns?: string[] }`; validar referencia de campos en `config-helpers.ts`.
- **G2**: refactor de `CollectionView.svelte` → recibe `fields` (name/type/label/unique/relationTo/hasMany), `useAsTitle`, `defaultColumns` (resuelto en la página con fallback id + 3) y `relatedUseAsTitle` (mapa `slug → useAsTitle` por colección relacionada). Render `<table>`, celda de la primera columna visible como enlace a `/admin/c/{col}/{id}`, y `renderCell` según tipo (relation usa el mapa de títulos).
- **G3**: panel "Columnas" dentro de `CollectionView` (o componente `ColumnsPanel.svelte`): checkboxes + flechas ↑/↓ + drag & drop; persistencia con clave `flexicms-admin-columns-{slug}`; mínimo 1 visible.
- **G4**: nuevo `src/pages/api/[col]/[id]/duplicate.ts` (`POST`): `get` → copia sin `id` (nuevo uuid via `randomUUID` o default del adapter) → aplicar sufijo ` (Duplicated)` con reintento ` (Duplicated N)` (max 10) a campos `slug`/`unique`/`useAsTitle` → `findInvalidRelations` → `create` → `201 { message, doc }`; colisión persistente → `409`.
- **G5**: columna de acciones (Duplicar / Eliminar) y checkbox de selección (fila + cabecera select-all) + botón "Eliminar seleccionados" usando `DELETE /api/[col]?where[id][in]=…` con `confirm()` y recarga.
- **G6**: placeholder `src/pages/admin/c/[collection]/[id].astro` dentro del `AdminLayout` ("edición no implementada").
- **G7**: estilos scoped con `--admin-*`; `overflow-x` en `.admin-table-*` para móvil.
- **G8**: `CollectionView.svelte` añade props `page`, `totalPages`, `totalDocs`, `hasPrevPage`, `hasNextPage` que la página Astro lee del query string y pasa al componente. El componente renderiza controles de paginación (prev/next + números + "Mostrando X–Y de Z") al pie de la tabla; al navegar, actualiza la URL con `history.replaceState` y vuelve a llamar a la API con `?page=N&limit=10`. Tras eliminar, si `page > totalPages` retrocede a la última página; al cambiar de página, limpia la selección en lote. Decisión: query param en vez de segmento de ruta para evitar colisión con `/admin/c/[collection]/[id]`.

## Orden sugerido

1. Tipos + validación `admin` (R1).
2. Endpoint `duplicate` (R4).
3. Refactor de tabla en `CollectionView.svelte` con render por tipo, enlace del primer campo y paginación (R2 + R8).
4. Panel de columnas con persistencia (R3).
5. Acciones de eliminar individual/batch (R5) y placeholder de edición (R6).
6. Estilos/responsive (R7) + verificación.

## Riesgos

- **Regresión en unique al duplicar**: la copia sin sufijo viola índices `unique`. Mitigado con la regla slug/unique/useAsTitle + reintento; verificar con un campo único real.
- **Populate de relaciones**: el título de relación depende de que la API devuelva el objeto poblado (depth default). Con `maxDepth: 0` o relación inválida debe caer al id.
- **Html drag & drop**: accesibilidad limitada; por eso se implementan también flechas ↑/↓.
- **`localStorage`**: clave por colección (`flexicms-admin-columns-{slug}`) para no mezclar configuraciones.
- **Paginación**: clamp a última página tras borrado y limpieza de selección al cambiar de página. Query param `page` en vez de segmento de ruta para evitar colisión con `/admin/c/[collection]/[id]` (R6). `history.replaceState` en vez de `pushState` para no ensuciar el historial.
- **Fuente única de datos**: fields/`useAsTitle`/`defaultColumns`/mapa de títulos se derivan de `flexicms.config` en la página Astro; el componente Svelte nunca importa el config.