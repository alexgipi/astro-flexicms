# Spec Datos iniciales de la tabla desde el servidor (SSR) — FlexiCMS

- **Referencia:** patrón SSR de Astro: el HTML inicial ya incluye los datos; la hidratación (island `client:load`) no hace un fetch inicial.
- **Ámbito:** que la primera carga de la tabla de colección (`CollectionView.svelte`) muestre los documentos sin parpadeo. Hoy el HTML inicial sale vacío (los `items` se cargan con `fetch` en `onMount`); con este cambio la página Astro consulta la BD en el frontmatter (SSR) y pasa la data como props, eliminando el estado "No hay documentos todavía." transitorio y el fetch redundante inicial.
- **Ámbito R5 (preferencias):** el punto anterior movió la *data* al server, pero las columnas visibles/orden seguían en `localStorage` (solo-cliente) → al recargar una página con columnas personalizadas, el SSR renderizaba los defaults y el orden "saltaba" al hidratar. Este cambio mueve las preferencias de columnas a **Astro Sessions** (server-side, por visitante) y el estado colapsado del sidebar a **cookies**, de modo que el primer HTML SSR ya refleja las preferencias. La spec además documenta la **hoja de ruta a tabla en BD** (Payload-style) para cuando exista auth.
- **Última actualización:** 2026-10-20
- **Dependencias:** spec `admin/collection-list` (tabla + paginación `?page`) y `admin/collection-search` (param `search` + regla de campos buscables). `astro.config` con `output: 'server'`.

## Contexto

`c/[collection].astro` monta la island `CollectionView` con `client:load`. El componente arranca con `items = []` y en `onMount` hace `await load()` → `GET /api/{slug}?...`. Con SSR, ese HTML inicial renderiza la tabla vacía y el mensaje "No hay documentos todavía." hasta que el cliente hidrata y responde el fetch: es el parpadeo que describe el usuario.

La página Astro es dinámica (`output: 'server'`) y ya importa `flexicms.config`; puede consultar la BD directamente (mismos helpers que la API) antes de renderizar y pasar la data ya resuelta. Para no duplicar lógica, la búsqueda (regla de campos), los límites y la meta de paginación se extraen a módulos compartidos, y se crea un helper `listCollection()` usado por la página (y disponible para la API).

## Requisitos

### R1 — Helpers compartidos en `lib`

- **R1.1** Nuevo `src/lib/search.ts`: mover desde `src/pages/api/[col].ts` las constantes `SEARCH_STRING_TYPES`, `SEARCH_TERM_MAX` y los helpers `searchableFieldsFor()` (regla R2.3 de la spec de búsqueda) y `buildSearchWhere()`, tipando el parámetro como `Collection`. La regla queda en un único sitio.
- **R1.2** Nuevo `src/lib/pagination.ts`: mover `DEFAULT_LIMIT` (10) y `paginationMeta(totalDocs, page, limit)` desde `[col].ts`. `[col].ts` importa `DEFAULT_LIMIT`, `paginationMeta` y los helpers de búsqueda desde lib, eliminando sus definiciones locales (sin cambios de comportamiento de la API).

### R2 — Helper `listCollection()` en `src/lib/collections.ts`

- **R2.1** Firma:
  ```ts
  listCollection(
    collection: Collection,
    options?: { page?: number; limit?: number; search?: string; where?: Where; clampPage?: boolean; draft?: boolean },
  ): Promise<ListCollectionResult>
  ```
  con `ListCollectionResult` = `{ docs, totalDocs, limit, totalPages, page, pagingCounter, hasPrevPage, hasNextPage, prevPage, nextPage }` (misma forma que la API).
- **R2.2** Comportamiento: `ensureSchema()`; `where` = merge de `options.where` con `buildSearchWhere` cuando `search` no vacío (igual que la API: `and` si hay `where` explícito, si no el `searchWhere` directo); sort `createdAt desc`; `count()` + `list()` con `page`/`limit`/`offset`; `populate()` con `flexicmsConfig.defaultDepth ?? 2` (relaciones pobladas, como la API por defecto, para el `useAsTitle` de las celdas).
- **R2.3** `clampPage` (default `true`): si `page > totalPages`, usa la última página válida (`Math.max(1, totalPages)`) para la consulta y la devuelve en el resultado. Evita páginas vacías por URL fuera de rango y la doble llamada.
- **R2.4** Con `draft: true` y Drafts habilitado, cada fila se reemplaza por su snapshot de versión más reciente antes de poblar relaciones. Sin Drafts, se conserva el documento principal.

### R3 — Fetch inicial en `[collection].astro`

- **R3.1** Tras resolver `coll`, `initialPage` e `initialSearch`: `const initial = coll ? await listCollection(coll, { page: initialPage, limit: DEFAULT_LIMIT, search: initialSearch, draft }) : null`, con `draft` verdadero únicamente si Drafts está habilitado.
- **R3.1.1** La página pasa `draft: true` a `listCollection` solo cuando `versions.drafts` está habilitado; el HTML inicial debe reflejar el mismo snapshot que la vista de edición.
- **R3.2** Se pasa a `CollectionView`:
  - `initialDocs={initial?.docs ?? []}`
  - `initialTotalDocs`, `initialTotalPages`, `initialHasPrevPage`, `initialHasNextPage` desde `initial` (0/1/false/false si `null`)
  - `initialPage={initial?.page ?? 1}` — **ya clampeado** por `clampPage`.
- **R3.3** Los datos llegan serializados (fechas ISO); la tabla ya renderiza strings (`formatDate`).

### R4 — `CollectionView.svelte`: estado inicial desde props, sin fetch inicial

- **R4.1** Nuevas props: `initialDocs = []`, `initialTotalDocs = 0`, `initialTotalPages = 1`, `initialHasPrevPage = false`, `initialHasNextPage = false` (además de las `initialPage`/`initialSearch` existentes).
- **R4.2** Estados se inicializan desde props usando wrappers (patrón actual `initialPageValue()`/`initialSearchValue()` para evitar el warning Svelte 5 `state_referenced_locally`): `items`, `totalDocs`, `totalPages`, `hasPrevPage`, `hasNextPage`, y `page` (que ahora sale correcto durante el SSR para la barra de paginación y los números activos). `searchDraft`/`searchTerm` se inicializan con `initialSearch` para que el chip `Filtrando por "…"` y el estado vacío diferenciado salgan correctos en el SSR.
- **R4.3** `onMount`: solo `restoreColumns()` + `updateUrl()` (corrige la URL si `?page` estaba fuera de rango y fue clampeado). **Desaparece el `await load()` inicial.**
- **R4.4** `load()` no cambia: sigue con `?page&limit&search` y el clamp post-borrado; se usa para paginación, búsqueda, crear, duplicar y eliminar.
- **R4.5** Si Drafts está habilitado, `load()` envía `draft=true` para mantener las filas sincronizadas con el snapshot más reciente tras acciones/recargas.

## Criterios de aceptación (Definition of Done)

- [x] R1: regla de búsqueda y meta de paginación extraídas a `lib`; la API los importa sin cambios de comportamiento.

- [x] R2: `listCollection()` replica la consulta de la API (búsqueda + sort + count/list + populate default) y clampa la página.

- [x] R3: la página Astro obtiene la data en SSR y la pasa como props.

- [x] R4: la tabla SSR ya muestra filas, paginación y chip de búsqueda; sin fetch inicial en `onMount`.

- [x] Sin regresión: paginación, búsqueda, crear/duplicar/eliminar y el clamp post-borrado siguen funcionando; `pnpm astro build` OK.

### R6 — Drafts en el listado SSR y cliente

- [x] R6.1: SSR y `CollectionView.load()` muestran el snapshot más reciente solo para colecciones con Drafts habilitado.
- [x] R6.2: Versions sin Drafts continúa mostrando el documento principal.
- [x] R6.3: SSR y recargas verificadas con `pnpm test:ssr` y `pnpm test:versions:drafts`.

### DoD R5 (preferencias server-side)

- [x] R5.1: el orden/visibilidad de columnas personalizado se refleja en el HTML SSR (sin el "salto" del `restoreColumns` por `localStorage`).

- [x] R5.2: perseguir cambios de columnas vía `PUT /api/admin/preferences` (sesión), con whitelist de keys y sanitizado de nombres contra los campos reales.

- [x] R5.3: el estado colapsado del sidebar se sirve desde cookie en el SSR y se persiste vía el mismo endpoint.

- [x] R5.4: sin `localStorage` ni en `CollectionView` ni en `Sidebar`; `pnpm astro build` OK.

## Requisitos R5 — Preferencias server-side (sesiones + cookies)

### R5.1 — Problema: `localStorage` es solo-cliente

Antes todo el estado de la tabla vivía en cliente, así que no se percibía. Ahora con SSR la data se sirve desde el server pero las columnas se cargan con `restoreColumns()` en `onMount` desde `window.localStorage` (`flexicms-admin-columns-posts` → `{"visible":["id","title","slug","author","published","rating"]}`). El HTML inicial renderiza con `defaultColumns` y, al hidratar, las columnas se reordenan → salto visual. Igual patrón en `Sidebar.svelte` (`flexicms-admin-sidebar`).

**Solución:** leer las preferencias en el server (SSR) para que el primer HTML ya las refleje, y escribir cambios a través de un endpoint.

### R5.2 — Astro Sessions para columnas

- **R5.2.1** Endpoint `PUT /api/admin/preferences`: body `{ key, value }` con whitelist (`flexicms-admin-columns-{slug}` → `context.session.set(key, value)`; `flexicms-admin-sidebar` → `context.cookies.set`). `Content-Type: application/json` (CSRF guard v7).
- **R5.2.2** En `[collection].astro`: `const saved = await Astro.session?.get(columnsKey(coll.slug))`; sanitizar (`sanitizeColumns`) y pasar `initialColumns` a `CollectionView`.
- **R5.2.3** `CollectionView` inicializa `columnOrder` desde `initialColumns` (patrón wrapper; replica `restoreColumns`): visibles en orden guardado + ocultas en orden de config. Sin `restoreColumns()` en `onMount`; `persistColumns()` dispara el `PUT`.
- **R5.2.4** Astro ≥ 5.7 con adapter Node configura un driver por defecto (filesystem) — no requiere cambios de `astro.config`.

### R5.3 — Cookies para el sidebar

- **R5.3.1** `AdminLayout` lee `Astro.cookies.get('flexicms-admin-sidebar')` y pasa `initialCollectionsOpen`/`initialGlobalsOpen` a `Sidebar`.
- **R5.3.2** `Sidebar` inicializa desde props, y `persist()` envía el `PUT` (cookie). Sin `$effect`/`onMount` de lectura.

### R5.4 — Hoja de ruta: preferencias en BD (Payload-style)

- **R5.4.1** Payload guarda preferencias por usuario en BD; FlexiCMS aún no tiene auth. Migración futura: tabla `flexicms_preferences(id, user_id, key, data, updatedAt)` con `user_id` nullable (visita anónima) y única `(user_id, key)`; al existir auth se resuelve el `user_id` desde la sesión y se lee/escribe en BD en lugar de la sesión. Los IDs de sesión actuales sirven como clave de anónimo el día de la migración.
- **R5.4.2** No se implementa en esta spec; queda documentado para el diseño de auth.

## Desviaciones del contrato

- La data inicial se obtiene con acceso directo a BD desde la página Astro (no un `fetch` al endpoint HTTP propio); es el patrón SSR natural en `output: 'server'` y evita self-fetch con base URL desconocida.
- La API `GET /api/[col]` NO se refactoriza a usar `listCollection` (soporta más opciones: sort/select/populate/depth/offset/pagination=false). Solo se comparten los helpers de búsqueda y paginación.
- La vista de detalle `[id].astro` placeholder y la carga de datos de globals/dashboard no se tocan.
- El driver de sesiones por defecto del adapter Node es filesystem (single-instance); al escalar a múltiples instancias habrá que cambiar el driver (`litefs`/`redis`). La cookie sirve como ID de sesión y como clave de preferencias anónimas para la futura migración a BD.
- El estado completo de la tabla (`page`, `search`) sigue en la URL (deep-links); solo las preferencias de columnas van a sesión.
