# Plan Plugin Redirects — FlexiCMS

- **Última actualización:** 2026-09-30
- **Estado:** pendiente; el core de plugins está implementado, pero no existe el paquete ni la colección administrada de Redirects.
- **Referencia:** `spec.md`; Payload source of inspiration `../../../docs/plugins/redirects.mdx`.
- **Depende de:** `../spec.md` y contrato de fields/collections existente.

## Estado actual

- FlexiCMS permite configurar colecciones, campos relationship/group/select y access en `FlexiCmsConfig`.
- `defineConfig` ya aplica plugins síncronos (`../../../src/lib/flexi/index.ts`); Redirects aún no tiene consumidor.
- No hay colección built-in de redirecciones ni un runtime resolver.

## Brechas

1. Falta el mecanismo de plugin y un paquete `@flexicms/plugin-redirects`.
2. Hay que adaptar la colección/campos de Payload al schema y access de FlexiCMS.
3. La doc de Payload deja la resolución en el frontend; FlexiCMS debe declarar ese límite para no prometer redirects runtime.

## Enfoque

1. Añadir una factory que devuelve un transformador del config.
2. Validar slugs de relación y conflicto de slug antes de añadir la colección.
3. Añadir campos `from`, destino interno/custom y status code con overrides opt-in.
4. Validar rutas para evitar traversal y esquemas ejecutables.
5. Probar configuración, validación y que el plugin no altera access ni registra runtime endpoint.

## Riesgos

- Una regla de redirect puede funcionar como open redirect si acepta esquemas arbitrarios.
- La referencia a un documento no concede acceso al documento; la aplicación debe respetar access por separado.
- Forzar acceso de lectura público por conveniencia sería una regresión de seguridad y no se permite.
