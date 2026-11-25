# Plan Root Components — FlexiCMS

Implementación y evidencia frente al contrato de `spec.md`.

- **Última actualización:** 2026-11-25
- **Estado:** Implementación completa: slots de inserción y reemplazo renderizados, incluido `settingsMenu` como popup floating-ui; verificado con typecheck Core/Astro, `test/astro/ssr/admin-settings-menu.spec.ts` y build de `templates/basic`. `views` sigue diferido a su spec.

## Estado actual

- `AdminConfig` en `packages/core/src/flexi/types.ts` no declara `components`.
- `packages/core/src/import-map/discover.ts` descubre `Field`, `beforeInput` y `afterInput` al recorrer campos de colecciones y globals; no descubre slots de `config.admin`.
- `packages/astro/src/index.ts` configura el alias del import map, mientras que `@flexicms/core` genera el contenido del mapa desde la configuración.
- El Admin contiene islas Svelte en rutas Astro; `Dashboard.svelte`, `Sidebar.svelte` y `LoginForm.svelte` son ejemplos de árboles de UI separados.
- Evidencia de estado: rutas anteriores; no hay implementación de root components ni pruebas dedicadas todavía.

## Brechas frente al contrato

1. No existe `AdminRootComponents` ni un tipo de referencia común para slots raíz; tampoco están modelados `graphics` y `logout` como objetos anidados.
2. El generador no recopila referencias de `admin.components` ni recorre sus subobjetos.
3. Ninguna ruta/slot raíz consume el import map para insertar o reemplazar componentes custom.
4. No hay contrato de props por slot; debe decidirse a medida que cada slot se implementa.
5. `views` requiere un contrato separado y queda fuera de este plan.

## Enfoque propuesto

1. Añadir tipos para los slots raíz soportados a `FlexiCmsConfig.admin.components`, conservando `graphics: { Icon, Logo }` y `logout: { Button }` como objetos anidados, sin importar componentes directamente desde Core.
2. Extender el descubrimiento del import map para recorrer referencias raíz, incluidos esos subobjetos, reutilizando `normalizeRef`, claves, deduplicación y diagnósticos del mecanismo existente.
3. En una fase posterior, integrar los slots progresivamente en Astro/Svelte. Mantener el fallback estándar y fijar las props públicas por slot al implementarlo.
4. Añadir tests Vitest de descubrimiento/import map para las referencias raíz.
5. Mantener `views` omitido hasta contar con una spec y un modelo de rutas propio.

## Fases propuestas

1. **Tipos y registro:** `AdminConfig`, definición de slots (incluidos objetos anidados `graphics`/`logout`) y descubrimiento/import map; tests de referencias anidadas/listas, deduplicación, rutas inválidas y configuración vacía.
2. **Slots de inserción:** Dashboard, Login, navegación y cabecera/acciones, agrupados según las superficies existentes en el Admin.
3. **Slots de reemplazo:** gráficos, logout y navegación completa; fallback y comportamiento de autenticación verificados.
4. **Cierre:** ejemplo de template consumidor, documentación y sincronización de los documentos de estado.

`providers` se descubre y ejecuta conforme a `specs/custom-components/custom-providers/`; `views` no se implementa en estas fases.
