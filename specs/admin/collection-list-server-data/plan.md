# Plan Datos iniciales de la tabla desde el servidor (SSR) — FlexiCMS

Análisis de la implementación actual frente al contrato (`spec.md`) y enfoque para completar las brechas.

- **Última actualización:** 2026-10-20
- **Estado:** completado y ampliado (R6 Drafts, 2026-10-20).

## Estado actual (implementado)

- `c/[collection].astro`: página dinámica (`output: 'server'`) que monta la island `CollectionView` con props de config (`slug`, `label`, `fields`, `defaultColumns`, `relatedUseAsTitle`, `initialPage`, `initialSearch`).
- `CollectionView.svelte`: `items`/meta de paginación empiezan en valores vacíos; `onMount` hace `await load()` → `GET /api/{slug}?page&limit&search`. El HTML SSR inicial sale con la tabla vacía ("No hay documentos todavía.") hasta hidratar.
- API `GET /api/[col].ts`: contiene la regla de búsqueda (`searchableFieldsFor`, `buildSearchWhere`, `SEARCH_STRING_TYPES`, `SEARCH_TERM_MAX`), `DEFAULT_LIMIT`/`MAX_LIMIT` y `paginationMeta`.
- `src/lib/collections.ts`: expone `getDb`, `ensureSchema`, `getCollection`; `src/lib/populate.ts` expone `populate(collection, docs, depth, options)`.
- `astro.config.mjs`: `output: 'server'`, adaptador node standalone.
- Datos: la DB se consulta con `count()` + `list()` y `populate()` (profundidad `flexicmsConfig.defaultDepth ?? 2`), el mismo camino que la API por defecto.
- Con Drafts habilitado, el listado SSR sustituye las filas por su snapshot más reciente; los fetches de `CollectionView` envían `draft=true`. Versions sin Drafts conserva la fila principal.

## Brechas frente al contrato

| # | Brecha | Requisito | Impacto |
| --- | --- | --- | --- |
| G1 | Regla de búsqueda, límites y meta de paginación viven en `[col].ts` | R1 | No reutilizables desde la página Astro sin duplicar |
| G2 | No existe `listCollection()` para consultar desde SSR | R2 | La página no puede obtener la data inicial en el frontmatter |
| G3 | La página no pasa la data inicial; el componente la ignora | R3, R4 | Parpadeo y fetch inicial redundante |

## Enfoque de implementación

- **G1**: crear `src/lib/search.ts` (mover `SEARCH_STRING_TYPES`, `SEARCH_TERM_MAX`, `searchableFieldsFor`, `buildSearchWhere`, tipando con `Collection`) y `src/lib/pagination.ts` (`DEFAULT_LIMIT`, `paginationMeta`). `[col].ts` pasa a importarlos y elimina las definiciones locales.
- **G2**: añadir `listCollection(collection, { page, limit, search, where, clampPage })` en `src/lib/collections.ts`:
  - `ensureSchema()`; `where` mergeado (búsqueda + `where` opcional, con `and` como la API); sort `createdAt desc`; `count()` y `list()` con offset `(page-1)*limit`; `populate(collection, rows, flexicmsConfig.defaultDepth ?? 2)`.
  - Clamp: si `clampPage` y `page > totalPages` → `effectivePage = Math.max(1, totalPages)`; la respuesta incluye `page: effectivePage` y la meta de `paginationMeta`.
- **G3**: `[collection].astro` llama a `listCollection` en el frontmatter y pasa `initialDocs` + meta. `CollectionView.svelte` inicializa `items`/`totalDocs`/`totalPages`/`hasPrevPage`/`hasNextPage`/`page`/`searchDraft`/`searchTerm` desde props mediante wrappers (patrón `initialPageValue()` existente; evita `state_referenced_locally`); `onMount` solo hace `restoreColumns()` + `updateUrl()`, sin `load()`. `load()` intacto para acciones posteriores.
- **R6**: `listCollection` acepta `draft`; para colecciones con Drafts aplica `latestVersionSnapshot()` por fila antes de `populate()`. La página Astro habilita esa opción desde `normalizeVersionsConfig`; las recargas cliente adjuntan `draft=true`.

## Orden sugerido

1. Docs de la spec.
2. G1: `search.ts` + `pagination.ts` + refactor de `[col].ts`.
3. G2: `listCollection()`.
4. G3: fetch SSR en la página Astro.
5. G3: inicialización en `CollectionView.svelte`.
6. Verificación (SSR de filas/paginación/chip, deep-links, acciones, build) + marcar tareas.

## Riesgos

- **Doble fuente de la meta de paginación**: tras extraer `paginationMeta` a lib, `[col].ts` y `listCollection` comparten la misma implementación; verificar con peticiones a la API que la respuesta no cambia.
- **Estado en SSR vs hidratación**: los estados se inicializan desde props idénticos serializados por Astro; los wrappers evitan warnings. El orden de columnas ahora también viene de props (sesión/cookie), por lo que SSR e hidratación coinciden también en preferencias.

## Fase R5 — Preferencias server-side (columnas + sidebar)

- **Brecha**: `restoreColumns()`/`Sidebar` leen `localStorage` en cliente → el primer HTML SSR usa defaults y hay "salto" al hidratar con preferencias guardadas.
- **Enfoque**:
  - `src/lib/preferences.ts`: `columnsKey(slug)` + `sanitizeColumns(visible, fields)` (descarta nombres inexistentes).
  - Endpoint `PUT /api/admin/preferences` (whitelist): `flexicms-admin-columns-*` → `context.session.set`; `flexicms-admin-sidebar` → `context.cookies.set`.
  - `[collection].astro` lee `Astro.session` → `initialColumns` (sanitizado); `CollectionView` inicializa `columnOrder` desde él y `persistColumns()` hace el `PUT`.
  - `AdminLayout` lee `Astro.cookies` → props a `Sidebar`; `persist()` hace el `PUT`.
  - Sin `window.localStorage` en ninguno de los dos componentes.
- **Verificación**: reordenar columnas → recargar → el HTML SSR ya sale en ese orden; campo eliminado de config se descarta; sidebar colapsado persiste en SSR; incógnito → defaults; `astro build` OK.
- **Riesgos**:
  - Driver de sesiones `fs` = single-instance (documentado; cambiar driver al escalar).
  - La sesión se crea en la primera visita al admin (`Set-Cookie` con el ID); aceptable y esperado.
  - `get`/`set` de sesión son async; el render y el endpoint deben `await` correctamente.
  - Migración futura a `flexicms_preferences(id, user_id, key, data)` documentada en la spec (R5.4), sin implementar.
- **`?page=` fuera de rango**: `clampPage` clampa server-side (respuesta con la última página y `page` correcto); `updateUrl()` en `onMount` corrige la barra de direcciones si difiere.
- **Relaciones pobladas**: `listCollection` debe aplicar `populate` default (depth de config) para que las celdas de relación muestren el `useAsTitle` en el SSR, como hace la API.
- **Fechas**: la serialización de props convierte `Date` a ISO; `formatDate`/`renderCell` ya manejan strings (verificado en la spec de lista).
