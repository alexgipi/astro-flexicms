# Tasks Custom Providers — FlexiCMS

Checklist de ejecución. Ver `plan.md` para el enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-12-12
- **Estado:** Propuesta; tipos e import map ya implementados, composición Svelte/integración en islas y QA pendientes.

## Fase 1 — Configuración e import map (R1–R2, R6.1)

- [x] `providers?: string | string[]` ya está en el tipo compartido (`AdminRootComponents` en `packages/core/src/flexi/types.ts`).
- [x] El import map ya descubre `admin.components.providers` (`packages/core/src/import-map/discover.ts`); cobertura en `discover.test.ts`.
- [ ] Preservar el orden de configuración en la composición, pese a deduplicar imports.
- [ ] Añadir tests Vitest para refs válidas, duplicadas, configuración vacía y diagnósticos con índice.
- [ ] Verificar regeneración del mapa en build/desarrollo.

## Fase 2 — Contrato y composición Svelte (R3–R4)

- [ ] Definir/documentar el provider Svelte 5 con `children: Snippet`, `{@render children()}` y `setContext`.
- [ ] Implementar el wrapper que resuelve providers del import map y anida `[A, B]` como `A > B > Isla`.
- [ ] Testear que un descendant en la misma isla puede leer el contexto del provider.
- [ ] Testear que el contexto no se asume disponible desde una isla independiente.
- [ ] Confirmar fallback: sin providers configurados, la isla mantiene su montaje actual.

## Fase 3 — Integración de islas Admin (R4, R6.2–R6.3)

- [ ] Inventariar islas y establecer cuáles reciben providers.
- [ ] Integrar providers en Dashboard y Sidebar según el alcance decidido.
- [ ] Integrar providers en islas de Login/autenticación si forman parte del alcance.
- [ ] Integrar providers en formularios/islas anidadas sin asumir que `setContext` asciende a contextos descendientes existentes.
- [ ] Documentar explícitamente las islas incluidas y no incluidas; verificar que no se promete un único contexto global.

## Fase 4 — SSR, aislamiento y verificación (R5, DoD)

- [ ] Crear estado del provider por instancia y evitar singleton mutable server-side.
- [ ] Añadir tests SSR e hidratación con dos instancias/islas y verificar aislamiento.
- [ ] Verificar markup inicial consistente y APIs browser-only diferidas a lifecycle cliente.
- [ ] Añadir ejemplo de provider Svelte 5 consumidor, no React.
- [ ] Ejecutar tests relevantes, typecheck Core/Astro y build de `templates/basic`.
- [ ] Actualizar `spec.md`, `plan.md`, `tasks.md` y `specs/README.md` al cerrar cada fase.

## Fuera de scope

- No implementar estado compartido entre islas mediante singleton `$state` como parte del provider API.
- No convertir el Admin a una sola isla Svelte.
- No prometer acceso a contextos/datos internos de Payload o FlexiCMS sin una API explícita.
- No implementar custom views en esta spec.
