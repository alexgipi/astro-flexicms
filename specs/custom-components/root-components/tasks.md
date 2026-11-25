# Tasks Root Components — FlexiCMS

Checklist de ejecución. Ver `plan.md` para el enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-11-25
- **Estado:** Implementación completa: slots de inserción y reemplazo renderizados, incluido `settingsMenu` como popup floating-ui; verificado con typecheck Core/Astro, `test/astro/ssr/admin-settings-menu.spec.ts` y build de `templates/basic`. `views` sigue diferido a su spec.

## Fase 1 — Tipos y descubrimiento/import map (R1–R2)

- [x] Añadir tipos raíz a `AdminConfig.components` sin importar componentes dentro de Core.
- [x] Tipar `graphics?: { Icon?: string; Logo?: string }` y `logout?: { Button?: string }` como objetos anidados; no crear propiedades planas con nombres punteados.
- [x] Tipar listas de inserción como referencias ordenadas y slots de reemplazo como referencia singular.
- [x] Dejar `views` fuera del tipo y anotar la dependencia de una spec específica.
- [x] Extender `discoverComponents` para los slots raíz de esta spec, recorriendo `graphics.Icon`, `graphics.Logo` y `logout.Button` dentro de sus objetos.
- [x] Reutilizar normalización, deduplicación y diagnóstico contextual del import map existente.
- [x] Añadir tests Vitest para slots singulares/listas y objetos anidados, refs repetidas, configuración vacía y paths inválidos con su ubicación completa.
- [x] Verificar regeneración del import map en build y en desarrollo.

## Fase 2 — Slots de inserción (R3)

- [x] Insertar `beforeDashboard`/`afterDashboard` respetando el contenido existente.
- [x] Insertar `beforeLogin`/`afterLogin` alrededor del formulario estándar.
- [x] Insertar `beforeNavLinks`/`afterNavLinks` dentro de la navegación predeterminada.
- [x] Insertar `actions` en su región de acciones de la cabecera.
- [x] Insertar `header` sobre la cabecera estándar del Admin (vía `HeaderWrapper.svelte` con `client:load`).
- [x] Implementar `settingsMenu` como popup floating-ui (`packages/astro/src/components/admin/Sidebar/SettingsMenu.svelte`): renderiza los componentes custom en orden desde el import map, recibe `close()` + `i18n` como props y oculta el engranaje cuando no hay configuración.
- [x] Mantener el orden de arrays y probar SSR/fallback en cada superficie implementada (evidencia: `test/astro/ssr/admin-settings-menu.spec.ts`).

## Fase 3 — Slots de reemplazo (R4)

- [x] Reemplazar `graphics.Icon` en su contexto correspondiente.
- [x] Reemplazar `graphics.Logo` en su contexto correspondiente.
- [x] Reemplazar `logout.Button` conservando el flujo estándar cuando el override use la acción FlexiCMS.
- [x] Reemplazar `Nav` completo cuando esté configurado.
- [x] Fallback predeterminado verificado manualmente para cada slot singular no configurado (rama `{:else}`).

## Fase 4 — Verificación y documentación (R5, DoD)

- [x] Añadir un ejemplo consumidor con componentes `.svelte` (`templates/basic/src/admin-custom-components/`).
- [x] Ejecutar typecheck de Core/Astro y build de `templates/basic` (2026-11-25, ambos en verde).
- [x] Actualizar `spec.md`, `plan.md`, `tasks.md` y `specs/README.md` al cerrar cada fase.

## Fuera de scope

- No añadir `admin.components.views` en este trabajo; requiere contrato y spec separados.
- Registrar/importar un path no equivale a renderizar su slot.
