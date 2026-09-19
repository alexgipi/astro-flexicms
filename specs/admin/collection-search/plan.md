# Plan Buscador de documentos en la tabla — FlexiCMS

Análisis de la implementación actual frente al contrato (`spec.md`) y enfoque para completar las brechas.

- **Última actualización:** 2026-09-19
- **Estado:** implementado y verificado.

## Estado actual (implementado)

- `CollectionView.svelte` carga `GET /api/{slug}?page=N&limit=10`, renderiza tabla con columnas configurables, paginación con `?page=` + `history.replaceState` (preservando otros query params) y acciones duplicar/eliminar. La página `c/[collection].astro` pasa `slug`, `label`, `fields`, `defaultColumns`, `relatedUseAsTitle` e `initialPage`.
- API `GET /api/[col]` (`src/pages/api/[col].ts`): `parseQuery` maneja `sort`/`limit`/`page`/`where`/`select`/`depth`; `count()` + `list()` con paginación sobre toda la colección.
- Operador `like` ya implementado: Postgres (`ILIKE`, palabras AND, escapado) y Mongo (`$regex` lookahead, escapado). `parseWhere` soporta `or`/`and` anidados y sintaxis `where[...]` y JSON.
- `CollectionAdmin` actual: `{ useAsTitle?: string; defaultColumns?: string[] }` con validación de campos top-level en `config-helpers.ts`.

## Estado frente al contrato

Las brechas G1–G3 están resueltas: `admin.searchFields`, el parámetro `search` en la API, búsqueda global, deep-link, chip de filtro y estado vacío diferenciado están implementados y verificados.

## Implementación realizada

- **G1**: ampliar `CollectionAdmin` en `src/lib/flexi/types.ts` con `searchFields?: string[]`. En `config-helpers.ts` (función de validación de `admin` existente), validar cada entrada: `id` o campo top-level con tipo en `{ text, textarea, slug, image }`; error si referencia fields no-string.
- **G2**: en `GET /api/[col].ts`, tras `parseQuery` y antes de `resolveNestedWhere`:
  - `term = (url.searchParams.get('search') ?? '').trim().slice(0, 100)`; si vacío, no aplicar.
  - Helper `searchableFieldsFor(collection)` que implementa la regla R2.3 (searchFields → id + useAsTitle + searchFields; solo useAsTitle → useAsTitle + strings; ninguno → id + strings).
  - `searchWhere = { or: campos.map(f => ({ [f]: { like: term } })) }`.
  - Merge: `where` del request no vacío → `{ and: [where, searchWhere] }`; si no → `searchWhere`. Se asigna a `parsed.options.where`.
  - Sin cambios en adaptadores (reutiliza `like`).
- **G3**: `CollectionView.svelte`:
  - Nuevo prop `initialSearch` (la página Astro lo lee de `Astro.url.searchParams`).
  - Estados `searchDraft` (input) y `searchTerm` (aplicado); debounce 300 ms con `setTimeout`, limpiado con `clearTimeout`.
  - `applySearch()`: si el term no cambió, no-op; si cambió → `searchTerm` actualizado, `page = 1`, `selectedIds = []`, `updateUrl()` (set/delete `search` con `replaceState`), `load()`. Form con Enter aplica de inmediato (cancela el debounce pendiente).
  - `updateUrl()`: también gestiona el param `search` (además de `page`).
  - `load()`: añade `&search=<encodeURIComponent(term)>` cuando `searchTerm` no vacío.
  - `onMount`: `page = initialPageValue(); searchDraft = searchTerm = initialSearch; restoreColumns(); await load();`.
  - UI: barra de búsqueda (form + input) encima de la tabla; chip `Filtrando por "…"` + ✕; estado vacío diferenciado con botón "Limpiar búsqueda".
  - Estilos scoped `--admin-*`.

## Verificación

- API con búsqueda simple, multi-palabra, por id parcial y combinada con `where`.
- Deep-link y restauración del término en el Admin.
- Paginación, duplicado, eliminación y creación sin regresiones.
- `pnpm astro build` en verde.

## Riesgos

- **`like` sobre campos no-string**: si `searchFields` lista un number/boolean/datetime, Postgres falla (`ILIKE` no existe para esos tipos) y Mongo falla (`$regex` sobre double/date). Mitigado por validación estricta en R1.2.
- **Debounce y estados**: el input (draft) y el término aplicado (URL) pueden desincronizarse si el usuario escribe y navega con paginación antes del debounce. Mitigado: Enter aplica al momento y el debounce se cancela al submit.
- **Deep-link**: `initialSearch` debe reflejarse en el input al montar (como `initialPage`); verificar prop serializado en la island.
- **Larga colisión de URL**: `search` es un único param, no una explosión de `where[...]`; cap de 100 car. La URL se mantiene legible y deep-linkable.
- **Regresión con paginación existente**: los cambios tocan `updateUrl`/`load`; verificar que `page` sigue conservando el resto de params (search incluido) y que el clamp post-borrado sigue operando.