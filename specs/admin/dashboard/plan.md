# Plan Admin Dashboard — FlexiCMS

Análisis de la implementación actual frente al contrato (`spec.md`) y enfoque para completar las brechas.

- **Última actualización:** 2026-09-11
- **Estado:** completado. Shell del admin implementado: `AdminLayout`, sidebar colapsable con persistencia, home de cards y rutas `c/[slug]`/`g/[slug]`.

> **Resultado de la ejecución (2026-09-11):** implementado según el enfoque descrito abajo y verificado — `astro build` OK y smoke test en dev (`/admin`, `/admin/c/posts`, `/admin/g/site_settings` responden 200; slugs inexistentes muestran "No encontrado" dentro del `AdminLayout`). Se conserva el comportamiento de listado/edición previo sin regresión.

## Estado actual (implementado)

- `src/pages/admin/index.astro` monta `Layout` (genérico, `src/layouts/Layout.astro`) + `Dashboard.svelte`.
- `src/components/Dashboard.svelte` contiene TODO el admin:
  - Selector inline por botones (`Colecciones` / `Globals`).
  - Sección colección: formulario de create (solo campo `title` + slug derivado) y listado `JSON.stringify` de docs vía `GET /api/{collection}`.
  - Sección global: formulario de edición con inputs según tipo (`text/textarea/boolean/datetime/relation` con IDs por coma), fetch de `GET /api/globals/{slug}` y guardado `PUT`.
  - Estilos inline en el `<style>` del componente.
- El config (`flexicms.config.ts`) se importa en `index.astro` y solo se pasan slugs (colecciones) y un subconjunto de campos (globals).
- No hay `localStorage`, ni layout compartido, ni estilos por variables CSS.

## Brechas frente al contrato

| # | Brecha | Requisito | Impacto |
| --- | --- | --- | --- |
| G1 | Sin layout de admin (no existe `AdminLayout`) | R1 | Todas las rutas futuras del admin carecen de shell |
| G2 | Navegación inline por estado, no por rutas | R2/R4 | No hay URLs por entidad, ni item activo |
| G3 | Sin sidebar colapsable ni persistencia | R2 | Sin estructura de navegación del admin |
| G4 | Sin home de cards | R3 | La entrada del admin no lista las entidades |
| G5 | Sin sistema de estilos compartido (uso de estilos inline) | R5 | Incoherencia y sin tema común |
| G6 | Sin manejo responsive | R6 | Insuficiente en pantallas estrechas |

## Enfoque de implementación (futuro)

- **G1/G5**: crear `AdminLayout.astro` (header + sidebar + `<slot/>`) y `src/styles/admin.css` con variables `--admin-*`. Las páginas `/admin` pasan a usarlo.
- **G2/G3**: nuevo `Sidebar.svelte` (island `client:load`) que recibe collections + globals (slug + label), secciones colapsables con estado en `localStorage`, y marcado del item activo comparando `window.location.pathname`.
- **G4**: refactor del `Dashboard.svelte` actual → `src/components/admin/Dashboard.svelte`, que solo renderiza las cards de home (con enlaces y botón "+").
- **G3/G4 (migración)**: el comportamiento actual de listado/edición se mueve a dos rutas: `src/pages/admin/c/[collection].astro` (listado + create) y `src/pages/admin/g/[global].astro` (edición de global), reutilizando la lógica extraída del `Dashboard.svelte` original. Son vistas de transición; su rediseño es de specs posteriores.
- **R4.3**: si el slug no existe en el config, las rutas renderizan un estado "no encontrado" dentro del `AdminLayout`.

## Orden sugerido

1. `admin.css` (variables) + `AdminLayout.astro`.
2. Migrar `/admin` (index) al nuevo layout con las cards (`Dashboard.svelte` home).
3. `Sidebar.svelte` con colapso + persistencia + item activo.
4. Rutas `c/[collection]` y `g/[global]` con el comportamiento actual extraído.
5. Responsive mínimo + verificación final.

## Riesgos

- **Regresión de globals:** al mover el formulario de edición a su propia ruta hay que conservar el cast por tipo (boolean/datetime/relation) y el `PUT /api/globals/{slug}`. Verificar guardado manualmente.
- **Create de colecciones** solo cubre `title` hoy; no compensar con un rediseño de formulario en esta spec (la edición general viene después).
- El `localStorage` puede guardar estado de colapso con una clave por versión del schema del admin; mantener una clave estable (`flexicms-admin-sidebar`).
- Mantener la fuente de datos única: collections/globals siempre derivados de `flexicms.config` en las páginas Astro, nunca duplicados en el componente Svelte.