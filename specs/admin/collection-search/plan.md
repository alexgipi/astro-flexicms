# Plan Buscador de documentos en la tabla — FlexiCMS

Análisis de la implementación actual frente al contrato (`spec.md`) y enfoque para completar las brechas.

- **Última actualización:** 2026-09-11
- **Estado:** sin empezar (la tabla, paginación y `like` ya existen).

## Estado actual (implementado)

- `CollectionView.svelte` carga `GET /api/{slug}?page=N&limit=10`, renderiza tabla con columnas configurables, paginación con `?page=` + `history.replaceState` (preservando otros query params) y acciones duplicar/eliminar. La página `c/[collection].astro` pasa `slug`, `label`, `fields`, `defaultColumns`, `relatedUseAsTitle` e `initialPage`.
- API `GET /api/[col]` (`src/pages/api/[col].ts`): `parseQuery` maneja `sort`/`limit`/`page`/`where`/`select`/`depth`; `count()` + `list()` con paginación sobre toda la colección.
- Operador `like` ya implementado: Postgres (`ILIKE`, palabras AND, escapado) y Mongo (`$regex` lookahead, escapado). `parseWhere` soporta `or`/`and` anidados y sintaxis `where[...]` y JSON.
- `CollectionAdmin` actual: `{ useAsTitle?: string; defaultColumns?: string[] }` con validación de campos top-level en `config-helpers.ts`.

## Brechas frente al contrato

| # | Brecha | Requisito | Impacto |
| --- | --- | --- | --- |
| G1 | No existe `admin.searchFields` en tipos ni validación | R1 | No se puede configurar el conjunto de campos buscables |
| G2 | La API ignora `?search=` | R2 | No hay búsqueda global; UI solo paginaría la página actual |
| G3 | Sin input de búsqueda en la UI; sin chip ni deep-link | R3 | No hay buscador en la tabla |

## Enfoque de implementación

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

## Orden sugerido

1. Docs de la spec (`spec.md`, `plan.md`, `tasks.md`).
2. G1: tipos + validación.
3. G2: `search` en la API.
4. G3: prop `initialSearch` en la página Astro.
5. G3: UI del buscador en `CollectionView.svelte`.
6. Verificación (API + deep-link + build + limpieza de datos de prueba).

## Riesgos

- **`like` sobre campos no-string**: si `searchFields` lista un number/boolean/datetime, Postgres falla (`ILIKE` no existe para esos tipos) y Mongo falla (`$regex` sobre double/date). Mitigado por validación estricta en R1.2.
- **Debounce y estados**: el input (draft) y el término aplicado (URL) pueden desincronizarse si el usuario escribe y navega con paginación antes del debounce. Mitigado: Enter aplica al momento y el debounce se cancela al submit.
- **Deep-link**: `initialSearch` debe reflejarse en el input al montar (como `initialPage`); verificar prop serializado en la island.
- **Larga colisión de URL**: `search` es un único param, no una explosión de `where[...]`; cap de 100 car. La URL se mantiene legible y deep-linkable.
- **Regresión con paginación existente**: los cambios tocan `updateUrl`/`load`; verificar que `page` sigue conservando el resto de params (search incluido) y que el clamp post-borrado sigue operando.