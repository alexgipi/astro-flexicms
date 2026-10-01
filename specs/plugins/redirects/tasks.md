# Tasks Plugin Redirects — FlexiCMS

- **Estado:** pendiente; el core de plugins está implementado, pero no existe el paquete ni la colección administrada de Redirects.

## Fase 1 — Diseño de colección

- [ ] Definir options, slug default, enabled y política de colección existente.
- [ ] Definir campos `from`, destino (relación o URL) y status code compatibles con FlexiCMS.
- [ ] Definir extension point para campos/access/admin sin reemplazos implícitos.

## Fase 2 — Plugin

- [ ] Crear `packages/plugin-redirects` como `@flexicms/plugin-redirects`.
- [ ] Aplicar transformación y validar colecciones destino.
- [ ] Validar rutas locales y URL custom seguras.
- [ ] No registrar redirects runtime ni ampliar Access Control.

## Fase 3 — Pruebas y docs

- [ ] Tests de schema, enabled, colecciones faltantes, duplicados, overrides y preservación.
- [ ] Tests para traversal, caracteres de control y esquemas URL peligrosos.
- [ ] Documentar consulta de reglas e integración en rutas Astro como responsabilidad del consumidor.
- [ ] Ejecutar typecheck del paquete y raíz, tests relacionados y build.
