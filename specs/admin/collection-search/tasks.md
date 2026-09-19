# Tasks Buscador de documentos en la tabla — FlexiCMS

Checklist de ejecución. Ver `plan.md` para el enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-09-12
- **Estado:** completado.

## Fase 1 — Config `admin.searchFields` (R1) ✅

- [x] `src/lib/flexi/types.ts`: añadir `searchFields?: string[]` a `CollectionAdmin`
- [x] `src/lib/flexi/config-helpers.ts`: validar cada entrada de `searchFields` (`id` o campo top-level string: text/textarea/slug/image); error si referencia non-string
- [x] Sin `searchFields` no se valida nada adicional

## Fase 2 — API param `search` (R2) ✅

- [x] `src/pages/api/[col].ts`: leer `search`, normalizar (trim + cap 100), vacío → sin filtro
- [x] Helper `searchableFieldsFor(collection)`: regla R2.3 (searchFields → id + useAsTitle + searchFields; solo useAsTitle → useAsTitle + strings; ninguno → id + strings)
- [x] Construir `{ or: [{ campo: { like: term } }, …] }` con el operador `like` existente
- [x] Merge con el `where` del request (`and` si hay where explícito, si no `searchWhere` directo)
- [x] Paginación/count operan sobre el total de coincidencias en toda la colección

## Fase 3 — UI del buscador (R3) ✅

- [x] `src/pages/admin/c/[collection].astro`: pasar prop `initialSearch` desde `Astro.url.searchParams`
- [x] `CollectionView.svelte`: prop `initialSearch`; estados `searchDraft`/`searchTerm`; debounce 300 ms + Enter inmediato
- [x] Aplicar búsqueda → page 1, limpiar selección, `updateUrl()` con param `search` (replaceState, preservando otros params)
- [x] `load()` añade `&search=<term>`; clamp post-borrado sigue operando en filtro activo
- [x] Barra de búsqueda + chip `Filtrando por "…"` con ✕
- [x] Estado vacío diferenciado: `Sin resultados para "…"` + "Limpiar búsqueda" vs. mensaje actual
- [x] `onMount`: input y término parten de `initialSearch`
- [x] Estilos scoped `--admin-*`

## Fase 4 — Verificación (DoD) ✅

- [x] API: `?search=prueba` en posts devuelve solo coincidencias con `totalDocs` global
- [x] API: búsqueda multi-palabra (`like` AND), por id parcial, y combinada con `where[]`
- [x] API: term >100 chars se recorta; `search=` vacío sin filtro
- [x] Deep-link `/admin/c/posts?search=…` restaura el término al montar
- [x] La paginación/duplicar/eliminar/create siguen funcionando dentro y fuera de la búsqueda
- [x] `pnpm astro build` sin errores

## Notas de verificación

- Rutas: `/admin/c/posts?search=prueba`, `/admin/c/posts?page=2&search=…`.
- Datos de seed: posts "Post de prueba #N" (21), users con name/email. Probar búsqueda que solo coincida en `body`/`slug` (posts) para validar campos string fuera de useAsTitle.
- Tras las pruebas, limpiar cualquier documento creado para verificar.