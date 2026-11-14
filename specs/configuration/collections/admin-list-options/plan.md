# Plan Opciones del listado Admin de colecciones — FlexiCMS

Análisis de brechas frente al contrato de `spec.md` y enfoque propuesto.

- **Última actualización:** 2026-11-13
- **Estado:** implementado y verificado (R1–R3).

## Estado actual

- `CollectionAdmin` declara `description?: ConfiguredLabel` y `pagination?: CollectionAdminPagination` en `packages/core/src/flexi/types.ts`.
- `resolveAdminListPagination` y `resolveAdminListLimit` en `packages/core/src/pagination.ts` centralizan defaults, opciones efectivas y normalización SSR sin cambiar la paginación pública.
- `packages/astro/src/pages/admin/c/[collection].astro` resuelve descripción y límite de la colección; `CollectionView.svelte` actualiza selector/URL, incluyendo el default de esa colección.
- `CollectionView.svelte` representa la descripción localizada como texto escapado en la cabecera compartida por tabla y grid.
- `validateCollectionListAdmin` en `packages/core/src/flexi/config-helpers.ts` valida forma, rangos, unicidad y coherencia, identificando colección y ruta.

## Brechas frente al contrato

- Brechas cerradas: descripción localizada, validación, defaults y límites por colección en SSR/selector/deep-links; suites específicas y build/typechecks pertinentes verificados.

## Enfoque propuesto

1. Tipos/validación implementados en `packages/core/src/flexi/types.ts` y `config-helpers.ts`.
2. Resolución común añadida a `packages/core/src/pagination.ts`; se usa solo en el listado Admin.
3. SSR pasa límites y descripción serializable al componente; este resuelve localización y opciones efectivas.
4. La descripción se muestra como texto bajo el título en la cabecera común a lista y grid.
5. SSR y cliente normalizan/actualizan `limit` con la configuración de la colección; el cambio vuelve a página 1 y recarga.
6. Tests de configuración, colecciones múltiples, localización, query limits y compilación SSR añadidos.

## Decisiones y riesgos

- Si `limits` se configura, `defaultLimit` debe pertenecer a ella; cuando se omite, se elige `10` si está disponible o el primer valor.
- Descripción localizada sigue el idioma/fallback del Admin y se renderiza como texto escapado.
- La resolución se usa únicamente en el List View Admin regular, no cambia los defaults de API/Local API ni la papelera.
