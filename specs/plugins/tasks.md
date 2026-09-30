# Tasks Plugins de configuración — FlexiCMS

- **Estado:** propuesta; la configuración no tiene propiedad `plugins` y `defineConfig` aún no transforma la configuración. No hay implementación iniciada.

## Fase 1 — Contrato

- [ ] Definir y exportar el tipo de plugin síncrono y la propiedad `plugins` de configuración.
- [ ] Definir la forma efectiva de la config y retirar la lista de plugins tras aplicarla.
- [ ] Documentar orden, disabled, errores, composición y reglas de colisión.

## Fase 2 — Integración en `defineConfig`

- [ ] Ejecutar plugins secuencialmente en el orden configurado.
- [ ] Ejecutarlos antes de registrar bloques y registrar los bloques de la config resultante.
- [ ] Propagar errores sin entregar configuración parcial.
- [ ] Preservar la compatibilidad de `defineConfig` sin plugins.

## Fase 3 — Tests y validación

- [ ] Añadir tests de orden, acumulación, sin plugins, disabled y excepción.
- [ ] Verificar preservación de colecciones/hooks/endpoints no modificados.
- [ ] Verificar que un bloque agregado por plugin se registra.
- [ ] Añadir casos de plugin incompatible y error de configuración explícito.
- [ ] Ejecutar typecheck, tests afectados, suite raíz y build.

## Fase 4 — Plugin consumidor

- [ ] Usar `@flexicms/storage-s3` como primer plugin real para validar adaptación multi-colección.
- [ ] Documentar el contrato público y los límites server-side.
- [ ] Registrar evidencia en `spec.md` y el índice cuando la fase se cierre.
