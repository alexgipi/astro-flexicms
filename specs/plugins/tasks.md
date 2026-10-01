# Tasks Plugins de configuración — FlexiCMS

- **Estado:** completado y verificado; pipeline de plugins y primer consumidor Stripe implementados.

## Fase 1 — Contrato

- [x] Definir y exportar `FlexiCmsPlugin`, `FlexiCmsPluginConfig` y `FlexiCmsConfigInput`.
- [x] Definir la forma efectiva de la config y retirar la lista de plugins tras aplicarla.
- [x] Documentar orden, disabled, errores, composición y reglas de colisión.

## Fase 2 — Integración en `defineConfig`

- [x] Ejecutar plugins secuencialmente en el orden configurado.
- [x] Ejecutarlos antes de registrar bloques y registrar los bloques de la config resultante.
- [x] Propagar errores sin entregar configuración parcial ni cambiar el registro anterior de bloques.
- [x] Preservar la configuración de `defineConfig` sin plugins.

## Fase 3 — Tests y validación

- [x] Añadir tests de orden, acumulación, sin plugins, disabled y excepción (`scripts/plugins-test.ts`).
- [x] Verificar preservación de colecciones/hooks/endpoints no modificados.
- [x] Verificar que un bloque agregado por plugin se registra.
- [x] Añadir casos de plugin incompatible y errores explícitos en el consumidor Stripe.
- [x] Ejecutar typecheck, tests afectados, suite raíz y build.

## Fase 4 — Primer plugin consumidor: Stripe

- [x] Usar `@flexicms/plugin-stripe` como primer plugin real para validar composición de endpoints.
- [x] Documentar el contrato público y los límites server-side.
- [x] Registrar evidencia en `spec.md` y el índice (`packages/plugin-stripe/src/plugin.test.ts`).
