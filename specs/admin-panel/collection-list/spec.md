# Spec List View de Colección (tabla) — FlexiCMS

- **Referencia:** List View de Payload (concepto; tabla de documentos con columnas configurables y acciones por fila).
- **Ámbito:** refactor del listado de colección (hoy `<ul><li><pre>` en `CollectionView.svelte`) a una tabla con columnas configurables (mostrar/ocultar/reordenar), título de relación via `useAsTitle`, paginación con estado en la URL, y acciones de duplicar/eliminar por fila y en lote.
- **Última actualización:** 2026-12-20 (R3: selector de columnas en pills compartido con Join; R9: sort de columnas y orden manual parity Payload).
- **Dependencias:** shell del Admin (`AdminLayout`, `src/styles/admin.css`) ya implementado; la ruta `/admin/c/[collection]` donde vive la vista. La vista de edición y el formulario de create siguen en specs posteriores.

## Contexto

`src/components/admin/CollectionView.svelte` lista hoy los documentos de una colección como una lista de `<pre>` con el `JSON.stringify` de cada doc, junto a un formulario de create (solo `title`). Esta spec convierte ese listado en una **tabla**:

- Solo un subconjunto de campos visibles (id + unos pocos más por defecto), configurable por el usuario.
- Celda de relación muestra el título del documento relacionado si la colección relacionada define `admin.useAsTitle`; si no, el id.
- Acciones por fila: duplicar y eliminar. Eliminación también en lote con checkboxes.
- El duplicado se hace en el servidor (`POST /api/[col]/[id]/duplicate`): copia el doc con un id nuevo y aplica sufijos para no violar únicos.

## Requisitos

### R1 — Config de colección (`admin`)

- **R1.1** Añadir a `Collection` en `src/lib/flexi/types.ts`:
  ```
  admin?: {
    useAsTitle?: string;
    defaultColumns?: string[];
  }
  ```
- **R1.2** Validación en `src/lib/flexi/config-helpers.ts`: `admin.useAsTitle` y cada entrada de `admin.defaultColumns` deben nombrar un campo top-level de la colección (error si no).
- **R1.3** Comportamiento por defecto si no hay config:
  - sin `useAsTitle` → el "título" del documento es el `id`;
  - sin `defaultColumns` → columnas visibles = `id` + primeros 3 campos de la colección. **Desviación para colecciones con auth**: los identificadores inyectados van primero → `id` + `email` + `username` + primeros 2 campos visibles restantes (5 columnas).
- **R1.4** La fuente única de datos sigue siendo `flexicms.config`: las páginas Astro derivan `useAsTitle`, `defaultColumns`, campos y un mapa `useAsTitle` por colección relacionada; los componentes Svelte no importan el config.

### R2 — Tabla de documentos (refactor de `CollectionView.svelte`)

- **R2.1** Sustituir el `<ul>`/`<pre>` por una `<table>` con tres zonas de columnas: checkbox de selección, columnas visibles configuradas, y columna de acciones.
- **R2.2** La **primera columna visible siempre es un enlace** a la edición del documento: `/admin/c/{collection}/{id}`. Por defecto esa celda es el `id`; si el usuario reordena las columnas y coloca otro campo primero (p. ej. `title`), ese campo se convierte en el enlace. La celda enlaza mostrando su valor.
- **R2.3** Render de cada celda según tipo:
  - `text`/`slug`/`textarea`/`image`/`number`: su valor como string; si falta o es `null`, `undefined` o `''`, mostrar `<No {label}>` (p. ej. `<No Title>`). También aplicar el placeholder a una celda formateada vacía; `false` y `0` son valores válidos.
  - `boolean`: ✓ / ✗.
  - `datetime`: formato legible local.
  - `relation`: si está poblada (objeto), toma el campo `admin.useAsTitle` de la colección relacionada; si la relacionada no lo define o no está poblada, muestra el `id`. `hasMany` → lista de títulos unida con ", ".
- **R2.4** Mensajes de éxito/error y recarga de la lista se conservan tras cada acción.
- **R2.5** Con Drafts habilitado, la lista muestra el snapshot más reciente del documento (incluido Autosave) tanto en SSR como en las recargas. Tener Versions sin Drafts no cambia el documento que muestra la lista: sigue siendo el documento principal.

### R3 — Barra de configuración de columnas

- **R3.1** Botón "Columnas" en la cabecera del listado que abre/cierra un panel.
- **R3.2** El panel lista todos los campos de la colección + el pseudo-campo `id` (label "ID"). Cada entrada es una pill estilo Payload: seleccionada con icono `×` y fondo `elevation-0`, oculta con icono `+` y borde `elevation-150`. **Todas las columnas son ocultables y reordenables, incluido el `id`**. El editor se implementa en `ColumnsPanel.svelte` y se reutiliza en el campo Join.
- **R3.3** Reordenación con **drag & drop de las pills**.
- **R3.4** No se puede dejar la tabla sin columnas: mínimo 1 columna visible (el checkbox y la columna de acciones no cuentan).
- **R3.5** Persistencia en `localStorage` con clave `flexicms-admin-columns-{slug}` guardando el orden de columnas visibles (`{ visible: string[] }`). Se restaura al cargar. Default: `admin.defaultColumns` o el fallback de R1.3.

### R4 — Duplicado

- **R4.1** Nuevo endpoint `POST /api/[col]/[id]/duplicate` (`src/pages/api/[col]/[id]/duplicate.ts`).
- **R4.2** Copia el documento con **id nuevo** (uuid generado como en create), conservando el resto de campos, incluidos los de relación (mismos ids).
- **R4.3** Regla de sufijo ` (Duplicated)` antes de insertar, sobre campos tipo `slug`, campos `unique: true`, y el campo `admin.useAsTitle` de la colección (aunque no sea único). Si el valor resultante colisiona, reintenta ` (Duplicated 2)`, ` (Duplicated 3)`… hasta 10 intentos; si sigue colisionando → `409 Conflict`.
- **R4.4** Valida relaciones con `findInvalidRelations` antes de insertar; responde `201` con `{ message, doc }`.
- **R4.5** `createdAt`/`updatedAt` son los defaults de la BD (nuevos).

### R5 — Eliminación

- **R5.1** Individual: botón de eliminar por fila → `DELETE /api/[col]/[id]`, con confirmación.
- **R5.2** En lote: checkbox en la cabecera para seleccionar/deseleccionar todas las filas visibles + botón "Eliminar seleccionados" (visible cuando hay selección) → `DELETE /api/[col]?where[id][in]=…`, con confirmación que muestra el número de doc seleccionados.
- **R5.3** Tras cada eliminación se recarga la lista y se muestra el resultado o el error.
- **R5.4** Si la eliminación (individual, en lote o al vaciar la papelera) incluye al usuario de la sesión activa, la vista redirige a `/admin/logout` (que limpia cookie y sesiones del adapter y lleva al login) en lugar de recargar la lista. La página SSR pasa el id del usuario actual (`currentUserId`) a la vista.

### R6 — Ruta de edición temporal (placeholder)

- **R6.1** Crear `/admin/c/[collection]/[id].astro` como página mínima dentro del `AdminLayout` indicando que la edición aún no está implementada.
- **R6.2** Objetivo: que el enlace del primer campo (R2.2) no quede roto. La spec de Edit View la sustituirá.

### R7 — Estilos y responsive

- **R7.1** CSS con las variables `--admin-*` existentes; estilos scoped para tabla, panel de columnas y botones de acción.
- **R7.2** La tabla permite scroll horizontal en pantallas estrechas (`overflow-x`); el panel de columnas sigue el mismo patrón visual que la sidebar.

### R9 — Sort de columnas y orden manual (parity Payload)

- **R9.1** Cada columna de datos de la tabla muestra flechas de sort ascendente/descendente en `.sort-column__buttons`, con estado activo (`sort-column__button--active`). Al pulsar una, se ordena vía API `?sort=field` / `?sort=-field`, se actualiza la URL (`sort`) con `history.replaceState`, se vuelve a página 1 y se limpia la selección. Pulsar de nuevo la flecha activa desactiva el sort: elimina `sort` de la URL y vuelve al orden por defecto (orden manual en colecciones orderable).
- **R9.2** El SSR hidrata `initialSort` desde `?sort=` para que la flecha activa y el orden se mantengan al recargar o compartir la URL.
- **R9.3** En colecciones `orderable` sin `defaultSort`, la cabecera de la columna de arrastre contiene un botón con `icon--sort` (orden manual). Al ordenar por un campo las flechas de campo quedan activas, el botón de orden manual inactivo y los drag handles de las filas quedan `disabled` con opacidad reducida y cursor `not-allowed`.
- **R9.4** Al pulsar el botón de orden manual se limpia el sort del campo, se elimina `sort` de la URL y se recarga la lista en orden manual; los drag handles vuelven a estar activos.

### R8 — Paginación

- **R8.1** Barra de paginación al pie de la tabla con navegación a la izquierda y metadatos a la derecha. La navegación solo aparece si `totalPages > 1`: iconos de página anterior/siguiente (deshabilitados en los extremos) y números de página. A la derecha se muestra el resumen `X-Y of Z` y el selector `Per Page`. Si no hay navegación, el bloque derecho permanece alineado a la derecha.
- **R8.2** El estado de la paginación se almacena en la URL como **query params `page` y `limit`**: `/admin/c/[collection]?page=N&limit=M`. El SSR lee ambos valores de `Astro.url.searchParams` y los pasa como `initialPage`/`initialLimit` (defaults: página `1`, límite `10`). Al cambiar de página o de tamaño de página, se actualiza la URL con `history.replaceState` (sin recargar) preservando cualquier otro query param existente; `limit` se omite cuando vale el default.
- **R8.3** **Decisión de diseño:** query params sobre segmentos de ruta. Un segmento `/admin/c/[collection]/[page]` colisionaría con la ruta de edición `/admin/c/[collection]/[id]` (R6), no es consistente con la API (que usa query params), y requeriría recargar la página completa del Astro en cada cambio.
- **R8.4** La vista consume los campos de paginación que ya devuelve la API: `page`, `totalPages`, `totalDocs`, `hasPrevPage`, `hasNextPage`. La petición se hace con `?page=N&limit=M` (default de la API: `10`). **Fuera de scope:** búsqueda/filtros de la API (specs posteriores; la API ya soporta `where`).
- **R8.5** Tras acciones que reducen el total de documentos (eliminar individual o en lote), si la página actual queda vacía (`page > totalPages`), se retrocede a la última página válida (`Math.max(1, totalPages)`) antes de recargar.
- **R8.6** La selección en lote (checkboxes) se mantiene solo dentro de la página visible. Al cambiar de página o de tamaño de página, se limpia la selección y se muestra un toast/info de "Selección limpiada".
- **R8.7** El selector `Per Page` ofrece las opciones `5`, `10`, `25`, `50` y `100`, usa `@floating-ui/dom` (`computePosition`, `autoUpdate`, `offset`, `flip`, `shift`) para el panel flotante y, al cambiar el valor, vuelve a la página 1 y recarga con el nuevo `limit`. El SSR lee y valida `?limit=` para que el deep-link cargue directamente con el tamaño correcto.

## Criterios de aceptación (Definition of Done)

- [x] R1: `admin.useAsTitle` y `admin.defaultColumns` tipados y validados; fallbacks definidos.

- [x] R2: tabla en lugar de `<pre>`; primera columna visible enlaza a `/admin/c/{col}/{id}`; celdas de relación usan `useAsTitle` del relacionado (fallback id); celdas vacías usan `<No {label}>` sin alterar `false`/`0`.
- [x] R2.5: con Drafts, SSR y recargas muestran la versión más reciente; Versions sin Drafts conserva el documento principal.

- [x] R3: panel de columnas compartido (`ColumnsPanel.svelte`) con pills Payload-style para mostrar/ocultar (incl. id), reordenar por drag & drop, persistencia y restauración.

- [x] R9: flechas asc/desc en cabeceras con sort API + URL, estado activo, SSR `initialSort` y orden manual orderable con handles deshabilitados al ordenar por campo y botón de cabecera para restaurar.

- [x] R4: `POST /api/[col]/[id]/duplicate` crea copia con id nuevo; sufijos en slug/unique/useAsTitle con reintento; colisión persistente → 409.

- [x] R5: eliminar individual y en lote funcionan (confirmación + recarga + estados).
- [x] R5.4: eliminar al usuario de la sesión propia redirige a `/admin/logout` en los tres flujos (individual, lote, vaciar papelera).

- [x] R6: `/admin/c/[collection]/[id].astro` placeholder operativo (sin 404).

- [x] R7: estilos coherentes y scroll horizontal en móvil.

- [x] R8: paginación funcional con `?page=N&limit=M`, navegación con iconos, resumen `X-Y of Z`, selector `Per Page` con `@floating-ui/dom`, clamp tras borrado, selección limpiada al cambiar de página/tamaño y deep-linkable.

- [x] Sin regresión: el create y el resto del shell del admin siguen funcionando.

> Verificado en navegador sobre `/admin/c/products`: sort por `title` (URL `?sort`), recarga SSR con sort activo, orden manual restaurado desde el botón `icon--sort`, handles deshabilitados durante el sort de campo y panel de columnas en pills compartido con el campo Join.

## Desviaciones del contrato

- La paginación usa `?page=N` sobre la URL de listado (`/admin/c/[collection]?page=N`). El tamaño de página queda fijo en el default de la API (10). No hay selector de page-size, búsqueda ni filtros en esta spec (la API ya soporta `where`; se añadirán en specs posteriores).
- El duplicado no permite sobrescribir campos desde la petición; el endpoint copia tal cual aplicando solo la regla de sufijos.
- La ruta de edición es un placeholder temporal; su espec completa es posterior.
- No se toca el formulario de create (solo `title`), ni las vistas de globals.
