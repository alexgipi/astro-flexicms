# Tasks List View de Colección (tabla) — FlexiCMS

Checklist de ejecución. Ver `plan.md` para el enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-12-09
- **Estado:** completado (Fases 1–9 + ajuste R5.4).

## Fase 1 — Config admin (R1) ✅

- [x] `src/lib/flexi/types.ts`: añadir `admin?: { useAsTitle?: string; defaultColumns?: string[] }` a `Collection`
- [x] `src/lib/flexi/config-helpers.ts`: validar que `useAsTitle` y cada `defaultColumns` sean campos top-level existentes
- [x] `src/lib/flexi/types.ts`: exportar `CollectionAdmin` (o el tipo equivalente) desde `src/lib/flexi/index.ts`

## Fase 2 — Endpoint duplicar (R4) ✅

- [x] `src/pages/api/[col]/[id]/duplicate.ts` (`POST`)
- [x] Copia del doc con id nuevo (uuid) conservando relaciones
- [x] Sufijo ` (Duplicated)` en campos `type: 'slug'`, `unique: true` y `admin.useAsTitle`; reintento ` (Duplicated N)` hasta 10
- [x] Colisión persistente → `409 Conflict`; éxito → `201 { message, doc }`
- [x] `findInvalidRelations` antes de insertar

## Fase 3 — Vista tabla y props (R2) ✅

- [x] `CollectionView.svelte` recibe `fields`, `useAsTitle`, `defaultColumns` y `relatedUseAsTitle` desde la página Astro
- [x] `src/pages/admin/c/[collection].astro` deriva y pasa esos props desde `flexicms.config` (fallback: id + 3)
- [x] Render `<table>` en vez del `<pre>`; columnas: checkbox + visibles + acciones
- [x] Primera columna visible enlaza a `/admin/c/{col}/{id}`
- [x] Celda por tipo: string/boolean ✓✗/datetime/relation (useAsTitle del relacionado, fallback id; hasMany ", ")
- [x] Celdas vacías/null/`''` muestran `<No {label}>`; `false` y `0` siguen siendo valores visibles
- [x] Mensajes ok/error y recarga tras acciones

## Fase 4 — Panel columnas (R3) ✅

- [x] Botón "Columnas" con panel de todas las columnas (incl. id)
- [x] Checkbox por columna: mostrar/ocultar (id incluido); mínimo 1 visible
- [x] Reordenar con drag & drop y flechas ↑/↓
- [x] Persistencia `flexicms-admin-columns-{slug}` en `localStorage` y restauración
- [x] Default = `admin.defaultColumns` o id + primeros 3 campos

## Fase 5 — Eliminar y editar placeholder (R5, R6) ✅

- [x] Botón eliminar por fila → `DELETE /api/[col]/[id]` con confirmación
- [x] Checkbox header select-all + botón "Eliminar seleccionados" → `DELETE /api/[col]?where[id][in]=…` con confirmación y conteo
- [x] Recarga y estados tras cada borrado
- [x] `src/pages/admin/c/[collection]/[id].astro` placeholder dentro del `AdminLayout` (sin 404)

## Fase 6 — Estilos y verificación (R7, DoD) ✅

- [x] Estilos scoped con variables `--admin-*` para tabla, panel y botones
- [x] Scroll horizontal de la tabla en móvil
- [x] Duplicado de un doc con slug único crea copia con ` (Duplicated)` y se puede guardar sin error
- [x] Eliminar individual y en lote funcionan; el create sigue funcionando (sin regresión)
- [x] Navegación: clic en el primer campo lleva a `/admin/c/{slug}/{id}` (placeholder)
- [x] Columnas reordenadas/ocultas persisten tras recargar

## Fase 7 — Paginación (R8) ✅

- [x] `CollectionView.svelte` consume `page`, `totalPages`, `totalDocs`, `hasPrevPage`, `hasNextPage` de la API y la página Astro pasa `page`/`limit` iniciales desde la URL (SSR)
- [x] Barra de paginación al pie de la tabla: navegación con iconos a la izquierda (solo con más de una página) y resumen `X-Y of Z` + selector `Per Page` a la derecha
- [x] Cambio de página → fetch `?page=N&limit=M` + actualización de la URL con `history.replaceState` (preservando otros query params, sin recargar)
- [x] Cambio de tamaño de página → vuelve a la página 1, limpia selección, actualiza `?limit=` y recarga
- [x] Tras eliminar (individual/lote), clamp a última página válida (`Math.max(1, totalPages)`) si la página queda vacía
- [x] Selección en lote se limpia al cambiar de página o de tamaño de página (con aviso)
- [x] Deep-link `?page=2&limit=25` restaura la página y el tamaño correctos al montar

## Fase 8 — Placeholders y snapshots draft ✅

- [x] `src/lib/admin/collection-cell.ts`: placeholder estilo Payload basado en el label; probado para null/undefined/`''` y valores presentes
- [x] `src/lib/collections.ts`: opción `draft` resuelve el snapshot más reciente antes de poblar la fila
- [x] SSR pasa `draft` solo cuando Drafts está habilitado; recargas client-side añaden `draft=true`
- [x] Una colección con Versions sin Drafts sigue mostrando el documento principal
- [x] SSR compile y resolución del snapshot autosaved verificados con `pnpm test:ssr` y `pnpm test:versions:drafts`

## Fase 9 — Rediseño de paginación estilo Payload ✅

- [x] `PerPageSelect.svelte` con panel flotante basado en `@floating-ui/dom` (`computePosition`, `autoUpdate`, `offset`, `flip`, `shift`)
- [x] Opciones `5/10/25/50/100` compartidas desde `PER_PAGE_OPTIONS` en `src/lib/pagination.ts`
- [x] Navegación con iconos anterior/siguiente y números a la izquierda, solo visible con `totalPages > 1`
- [x] Resumen `X-Y of Z` y selector `Per Page` a la derecha; el bloque derecho sigue a la derecha si no hay navegación
- [x] Estado `limit` + `initialLimit`, deep-link `?limit=` validado en SSR y actualización de URL al cambiar el tamaño
- [x] Al cambiar `Per Page`, vuelve a página 1 y limpia la selección
- [x] `pnpm typecheck`, `pnpm build` y `pnpm test:ssr` en verde; verificado el HTML SSR con `?limit=5` (2 páginas) y `?limit=100` (1 página); QA visual con Chrome headless (posiciones, panel flotante y cambio de tamaño)

## Fase 10 — Ajuste R5.4: logout al eliminar tu propio usuario ✅

- [x] `pages/admin/c/[collection].astro` pasa `currentUserId={String(user?.id ?? '')}` a `CollectionView.svelte`
- [x] `CollectionView.svelte` comprueba los ids eliminados (individual, lote — ids pedidos + `docs` de la respuesta — y vaciar papelera) y redirige a `/admin/logout` si incluye al usuario de la sesión
- [x] Cobertura en `test/astro/ssr/ssr-check-collection-view.spec.ts` (prop pasada, helper `deletedOwnUser` y 3 redirecciones a `/admin/logout`)

## Notas de verificación

- Rutas: `/admin/c/posts` (tabla), `/admin/c/posts/{id}` (placeholder), paginación en `/admin/c/posts?page=2&limit=25`.
- Duplicar un post: el `slug` (y `title`) deben quedar como `… (Duplicated)` y el nuevo doc listarse con el slug modificado.
- Editar columnas en `posts`, recargar, y comprobar que la configuración se mantiene.
