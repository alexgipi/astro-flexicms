# Tasks Datos iniciales de la tabla desde el servidor (SSR) — FlexiCMS

Checklist de ejecución. Ver `plan.md` para el enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-10-20
- **Estado:** completado y ampliado (R6 Drafts, 2026-10-20).

## Fase 1 — Helpers compartidos en lib (R1)

- [x] `src/lib/search.ts`: mover `SEARCH_STRING_TYPES`, `SEARCH_TERM_MAX`, `searchableFieldsFor()`, `buildSearchWhere()` desde `[col].ts` (tipado `Collection`)
- [x] `src/lib/pagination.ts`: mover `DEFAULT_LIMIT` y `paginationMeta()` desde `[col].ts`
- [x] `src/pages/api/[col].ts`: importar los helpers de lib y eliminar las definiciones locales (sin cambio de comportamiento)

## Fase 2 — Helper `listCollection()` (R2)

- [x] `src/lib/collections.ts`: `listCollection(collection, { page, limit, search, where, clampPage })`
- [x] Merge de `where` + `buildSearchWhere` (`and` si hay where, si no `searchWhere` directo)
- [x] Sort `createdAt desc`, `count()` + `list()` con page/limit/offset, `populate()` con `defaultDepth ?? 2`
- [x] `clampPage` (default true): page > totalPages → última válida; respuesta con `page` clampeado y meta de `paginationMeta`

## Fase 3 — Fetch inicial SSR (R3)

- [x] `src/pages/admin/c/[collection].astro`: `const initial = coll ? await listCollection(coll, { page: initialPage, limit: DEFAULT_LIMIT, search: initialSearch }) : null`
- [x] Pasar `initialDocs`, `initialTotalDocs`, `initialTotalPages`, `initialHasPrevPage`, `initialHasNextPage` e `initialPage` ya clampado (`initial.page`)

## Fase 4 — `CollectionView.svelte` (R4)

- [x] Nuevas props `initialDocs`, `initialTotalDocs`, `initialTotalPages`, `initialHasPrevPage`, `initialHasNextPage`
- [x] Inicializar `items`/`totalDocs`/`totalPages`/`hasPrevPage`/`hasNextPage`/`page` desde props con wrappers (sin `state_referenced_locally`)
- [x] Inicializar `searchDraft`/`searchTerm` desde `initialSearch` (chip y estado vacío correctos en SSR)
- [x] `onMount`: solo `restoreColumns()` + `updateUrl()`; eliminar el `load()` inicial
- [x] `load()` intacto para paginación/búsqueda/crear/duplicar/eliminar y clamp post-borrado

## Fase 5 — Verificación (DoD)

- [x] `/admin/c/posts` SSR con filas reales y "Mostrando 1–10 de 20"
- [x] `/admin/c/posts?page=2` con filas de la página 2 y número activo correcto
- [x] `/admin/c/posts?search=prueba` con filas filtradas y chip en SSR
- [x] `/admin/c/posts?page=999` clampa a la última página (datos correctos + URL corregida)
- [x] Acciones post-mount (paginación, búsqueda, duplicar/eliminar, create) sin regresión
- [x] `pnpm astro build` sin errores

## Notas de verificación

- Comprobar en el HTML SSR (no en la isla hidratada) que el `<tbody>` ya contiene filas y que la info de paginación/chip salen servidas.
- La API no debe cambiar su respuesta tras el refactor de imports (comparar `GET /api/posts`).
- Datos de prueba: posts con "Post de prueba #N"/"Post N" y users con role/viewer para búsquedas.

## Fase 6 — Capa de preferencias en lib (R5.2/R5.4)

- [x] `src/lib/preferences.ts`: `columnsKey(slug)` (`flexicms-admin-columns-{slug}`) y `sanitizeColumns(visible, fields)` (solo nombres existentes, sin duplicados)

## Fase 7 — Endpoint de preferencias (R5.2.1/R5.3)

- [x] `src/pages/api/admin/preferences.ts` `PUT` `{ key, value }` con whitelist: `flexicms-admin-columns-*` → `context.session.set`; `flexicms-admin-sidebar` → `context.cookies.set`
- [x] Validación (key permitida, value con la forma esperada) y `Content-Type: application/json` (CSRF guard)

## Fase 8 — Columnas desde sesión (R5.2.2/R5.2.3)

- [x] `[collection].astro`: leer `Astro.session` → `sanitizeColumns` → prop `initialColumns`
- [x] `CollectionView.svelte`: `columnOrder` desde `initialColumns` (wrapper), eliminar `restoreColumns()`/`localStorage`, `persistColumns()` → `PUT /api/admin/preferences`
- [x] Sin regresión en toggle/move/reorder y en la persistencia de la info de la tabla

## Fase 9 — Sidebar desde cookie (R5.3)

- [x] `AdminLayout.astro`: leer `Astro.cookies` → props `initialCollectionsOpen`/`initialGlobalsOpen`
- [x] `Sidebar.svelte`: inicializar desde props (wrapper), `persist()` → `PUT /api/admin/preferences`, sin `localStorage`

## Fase 10 — Verificación R5 (DoD R5)

- [x] Reordenar/ocultar columnas → recargar `/admin/c/posts` → HTML SSR con ese orden (sin salto)
- [x] Campo de columnas eliminado de `flexicms.config` → se descarta y aplica defaults
- [x] Sidebar colapsado → recargar → SSR colapsado
- [x] Incógnito/sesión nueva → defaults (por visitante)
- [x] `pnpm astro build` sin errores

## Fase 11 — Snapshot draft en el listado (R6) ✅

- [x] `listCollection` acepta `draft` y aplica `latestVersionSnapshot()` antes de poblar documentos.
- [x] `[collection].astro` activa el snapshot solo si Drafts está habilitado.
- [x] `CollectionView.load()` añade `draft=true` al consultar el listado.
- [x] Versions sin Drafts no altera la lectura de la tabla principal.
- [x] Verificado con `pnpm test:ssr`, `pnpm test:versions:drafts`, `pnpm typecheck`.
