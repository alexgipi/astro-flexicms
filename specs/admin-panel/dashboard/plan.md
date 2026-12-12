# Plan Admin Dashboard — FlexiCMS

Implementación y evidencia frente al contrato de `spec.md`.

- **Última actualización:** 2026-11-14
- **Estado:** Fases 1–5 completas; Dashboard con secciones predeterminadas y agrupadas.

## Estado actual

- `packages/astro/src/pages/admin/index.astro` deriva los recursos visibles desde la configuración y pasa `group` al Dashboard; `group: false` se excluye.
- `packages/astro/src/components/admin/Dashboard.svelte` conserva las secciones por tipo para recursos sin grupo y renderiza una sección de cards por cada grupo configurado.
- `packages/astro/src/lib/admin-navigation-model.ts` resuelve la etiqueta localizada y combina colecciones y globals bajo el mismo encabezado, compartiendo las reglas del sidebar.
- Evidencia: `test/astro/ssr/admin-dashboard-groups.spec.ts`, `test/core/unit/admin-navigation.unit.spec.ts`, typecheck de `@flexicms/astro` y build del template SSR.

## Enfoque implementado

1. La fuente de recursos sigue siendo `flexicms.config`; solo las colecciones accesibles y los globals visibles llegan a la home.
2. Los recursos sin grupo se muestran bajo **Collections**/**Globals**; `group: false` no produce una card.
3. Los recursos agrupados reutilizan `buildGroupedAdminNavigation`, por lo que la etiqueta activa y el fallback localizado son iguales a los del sidebar.
4. Cada sección agrupada contiene cards mixtas de colección/global, con los enlaces existentes.
5. La vista responde a cambios de idioma mediante el contexto reactivo de i18n.

## Decisiones

- El Dashboard no crea un modelo de agrupación paralelo: usa el mismo builder del sidebar.
- Las cards mantienen el diseño responsive y su navegación actual; únicamente cambia la sección que las contiene.
- Las opciones de configuración no cubiertas por `configuration/admin-navigation` siguen fuera de alcance.
