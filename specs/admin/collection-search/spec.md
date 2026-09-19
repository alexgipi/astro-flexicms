# Spec Buscador de documentos en la tabla — FlexiCMS

- **Referencia:** concepto de búsqueda global en listados de CMS/Payload (búsqueda sobre toda la colección, no solo la página visible).
- **Ámbito:** añadir un buscador a la vista de lista de colección (`CollectionView.svelte`) que filtre **todos los documentos de la BD** (la API ya consulta toda la colección: `count()` + `list()` con `where`), con estado en la URL (deep-link) e integración con la paginación existente.
- **Última actualización:** 2026-09-11
- **Dependencias:** la spec `admin/collection-list` (ya cerrada) que implementó la tabla, la paginación con `?page=N` y el patrón `history.replaceState` preservando otros query params.

## Contexto

`CollectionView.svelte` carga `GET /api/{slug}?page=N&limit=10` y solo muestra una página. El usuario quiere un buscador que no sea "un filtro de los docs de la página", sino que busque en **todos los documentos** de la colección. La API ya devuelve los metadatos de paginación sobre el total de coincidencias (`totalDocs`, `totalPages`, …), y el operador `like` (case-insensitive, multi-palabra AND) ya está implementado en los adaptadores Postgres (`ILIKE` escapado) y Mongo (`$regex` lookahead escapado). El buscador construye ese filtro server-side mediante un **nuevo query param `?search=`** y se combina con la paginación y con cualquier `where` existente.

## Requisitos

### R1 — Config `admin.searchFields`

- **R1.1** Añadir `searchFields?: string[]` a `CollectionAdmin` en `src/lib/flexi/types.ts` (junto a `useAsTitle`/`defaultColumns`).
- **R1.2** Validación en `src/lib/flexi/config-helpers.ts`: cada entrada de `searchFields` debe ser `id` o un campo top-level de la colección **de tipo string** (`text`/`textarea`/`slug`/`image`). Se rechaza como error cualquier referencia a número/boolean/datetime/relation — garantiza que el operador `like` funcione en ambos adaptadores (un `ILIKE`/`$regex` sobre `DOUBLE PRECISION`/date falla en runtime).
- **R1.3** Sin `searchFields` no se valida nada adicional.

### R2 — API: query param `search` (server-side)

- **R2.1** En `GET /api/[col]` (`src/pages/api/[col].ts`), tras `parseQuery` y antes de `resolveNestedWhere`, se lee el param `search`.
- **R2.2** Normalización: `trim()`, cap a 100 caracteres (cualquier exceso se recorta). Term vacío tras trim → no se aplica filtro.
- **R2.3** **Regla de campos buscables** (autoritativa, decisión de producto):

  1. Si la colección define `admin.searchFields` (aunque sea `[]`) → se busca por `id` + `useAsTitle` (si existe) + cada entrada de `searchFields`. `id` y `useAsTitle` se incluyen **siempre**, aunque no estén listados en `searchFields`.
  2. Si no define `searchFields` pero sí `admin.useAsTitle` → se busca por `useAsTitle` + los campos de tipo string de la colección.
  3. Si no define ninguno → se busca por `id` + los campos de tipo string de la colección.

  Los "campos de tipo string" = campos top-level con `type` en `{ text, textarea, slug, image }`.
- **R2.4** El filtro se construye como `{ or: [ { campo: { like: term } }, … ] }` usando el operador `like` ya soportado por ambos adaptadores.
- **R2.5** Merge con un `where` existente: si el `where` parseado del request no está vacío → `{ and: [whereExistente, searchWhere] }`; si está vacío → `searchWhere` tal cual.
- **R2.6** Resultado: la paginación y `count()` operan sobre el total de coincidencias en **toda la colección**, no sobre la página actual.

### R3 — UI del buscador en `CollectionView.svelte`

- **R3.1** Nueva barra de búsqueda sobre la tabla con un input y placeholder tipo "Buscar en {label}…". Enviar con Enter aplica de inmediato; escribir en el input aplica con **debounce de 300 ms**.
- **R3.2** Al aplicar una búsqueda nueva o distinta: `page = 1`, se limpia la selección en lote, y se actualiza la URL con `history.replaceState` (param `search`, preservando `page` y otros params), igual que el patrón de `?page` de la spec anterior.
- **R3.3** `load()` añade `&search=<term>` a la petición cuando hay término activo.
- **R3.4** Chip de búsqueda activa: `Filtrando por "…"` con botón ✕ para limpiar (borra input y término, vuelve al listado paginado).
- **R3.5** Estado vacío diferenciado: con búsqueda activa sin resultados → `Sin resultados para "…"` + botón "Limpiar búsqueda"; sin búsqueda → mensaje actual ("No hay documentos todavía.").
- **R3.6** Deep-link: la página Astro pasa `initialSearch` desde `Astro.url.searchParams.get('search')` (como `initialPage` para `page`). Al montar, el input y el término parten de ese valor.
- **R3.7** La paginación y el clamp post-borrado (spec `collection-list` R8.5) siguen funcionando igual dentro del filtro activo.
- **R3.8** Estilos con las variables `--admin-*` existentes (mismo patrón que el input de create).

## Criterios de aceptación (Definition of Done)

- [x] R1: `admin.searchFields` tipado y validado (campos top-level string; `id`/`useAsTitle` no requieren estar listados).

- [x] R2: `?search=` filtra en toda la colección con los campos según la regla R2.3; se combina con `where` y con la paginación; term normalizado (trim + cap 100).

- [x] R3: la búsqueda se aplica con debounce/Enter, resetea a página 1, limpia la selección, actualiza la URL (deep-linkable) y muestra chip + estados vacío diferenciado.

- [x] Sin regresión: la tabla, paginación, duplicar/eliminar y el create siguen funcionando.

## Desviaciones del contrato

- Es un **añadido FlexiCMS**: Payload REST no tiene un query param `search` (la búsqueda se expresa con `where[...][like]`). Aquí se opta por `?search=` server-side (decisión de producto) para URL limpia, single source of truth de los campos buscables y facilidad de evolución (p. ej. índices/full-text).
- La búsqueda **no** alcanza títulos de relaciones (p. ej. nombre del autor al buscar en posts). Requeriría resolver `nested-where`; queda para una spec posterior.
- Los campos `searchFields` se limitan a tipos string para que `like` sea válido en los dos adaptadores; no se incluyen number/boolean/datetime.