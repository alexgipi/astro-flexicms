# Plan Custom Providers — FlexiCMS

Implementación y evidencia frente al contrato de `spec.md`.

- **Última actualización:** 2026-12-12
- **Estado:** Propuesta; tipos e import map ya implementados, composición Svelte/integración en islas y QA pendientes.

## Estado actual

- `FlexiCmsConfig.admin.components` existe en `packages/core/src/flexi/types.ts` (`AdminConfig.components?: AdminRootComponents`) e incluye `providers?: string | string[]` (junto a `settingsMenu`, `Nav` y slots de inserción).
- `packages/core/src/import-map/discover.ts` descubre también las refs de `admin.components.providers` (`add(components.providers, 'providers')`); cobertura en `packages/core/src/import-map/discover.test.ts`.
- El Admin Astro contiene varias islas Svelte independientes (por ejemplo `Dashboard.svelte`, `Sidebar.svelte` y los formularios de autenticación).
- Los componentes Svelte existentes usan `setContext`/`getContext` en árboles locales, por ejemplo `DocForm.svelte`/`FieldRenderer.svelte`; no hay un sistema de providers raíz.
- Evidencia de estado: rutas anteriores; no hay configuración, runtime ni tests de custom providers todavía.

## Brechas frente al contrato

1. ~~No existe la propiedad tipada `admin.components.providers`.~~ Resuelto: `providers?: string | string[]` en `AdminRootComponents`.
2. ~~El import map no incorpora refs de providers.~~ Resuelto: `discover.ts` ya las registra; falta la composición que las consuma.
3. No existe un wrapper que componga providers configurados alrededor de una isla Svelte.
4. No hay contrato documentado para providers Svelte 5, SSR, hidratación ni aislamiento.
5. No hay una única raíz Svelte que abarque todas las rutas/islas; por diseño de esta propuesta no se intenta simular que sí la hay.

## Enfoque propuesto

1. Añadir `providers` como una lista ordenada de referencias al tipo compartido de `admin.components`.
2. Añadir sus refs al generador de import map, conservando el orden de configuración al componer wrappers aunque el mapa deduplique imports.
3. Implementar un adaptador Svelte que anide los providers y la isla raíz, con el primer provider como wrapper externo.
4. Integrar el adaptador en cada isla Admin que forme parte del alcance acordado. Cada montaje mantiene su propio árbol/contexto.
5. Publicar el contrato Svelte 5 (`children` snippet, `setContext`/`getContext`) y reglas SSR; no prometer datos/hook APIs de Payload.
6. Probar el comportamiento en SSR e hidratación y verificar aislamiento entre instancias y requests.

## Fases propuestas

1. **Tipos/import map:** definición de `providers`, descubrimiento, normalización/deduplicación y tests de configuración.
2. **Composición Svelte:** wrapper de providers con orden externo→interno y un test mínimo de contexto en descendientes.
3. **Integración Admin:** integrar el wrapper en las islas acordadas (Dashboard, Sidebar, autenticación, formularios y otras según el inventario); documentar exclusiones.
4. **SSR/consumidor:** tests de SSR/hidratación, aislamiento y ejemplo de template consumidor; verificar Core/Astro y build.

## Decisiones abiertas para implementación

- Inventariar qué islas deben recibir providers en la primera integración, particularmente las vistas de autenticación y las islas anidadas de formularios/drawers.
- Resolver el montaje sin crear una isla adicional innecesaria cuando el provider ya pueda envolver directamente la isla raíz.
- Los props públicos distintos de `children` se difieren; cualquier necesidad debe justificarse por una isla concreta y diseñarse sin filtrar datos sensibles.
