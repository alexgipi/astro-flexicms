# Plan Admin Dashboard — FlexiCMS

Implementación y evidencia frente al contrato de `spec.md`.

- **Última actualización:** 2026-12-16
- **Estado:** Fases 1–6 completas; Dashboard con secciones predeterminadas y agrupadas, sidebar móvil como drawer off-canvas.

## Estado actual

- `packages/astro/src/pages/admin/index.astro` deriva los recursos visibles desde la configuración y pasa `group` al Dashboard; `group: false` se excluye.
- `packages/astro/src/components/admin/Dashboard.svelte` conserva las secciones por tipo para recursos sin grupo y renderiza una sección de cards por cada grupo configurado.
- `packages/astro/src/lib/admin-navigation-model.ts` resuelve la etiqueta localizada y combina colecciones y globals bajo el mismo encabezado, compartiendo las reglas del sidebar.
- En móvil (`≤720px`) `.admin-shell-sidebar` sale del flujo y se transforma en drawer; un backdrop compartido con el toggle cierra la navegación. `packages/astro/src/lib/admin-nav-shell.ts` centraliza las clases del shell para que toggle y sidebar no se desincronicen.
- Evidencia: `test/astro/ssr/admin-dashboard-groups.spec.ts`, `test/core/unit/admin-navigation.unit.spec.ts`, `test/astro/ssr/admin-navigation.spec.ts` (drawer + backdrop), `pnpm test:ssr`, build del template SSR y QA en navegador a 390×844/720px.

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
- El breakpoint móvil se mantiene en 720px para no alterar el layout desktop; el drawer se sitúa por encima del breadcrumb (z 200) y por debajo de los modales (z 1000).
