# Plan Plugins de configuración — FlexiCMS

- **Última actualización:** 2026-09-30
- **Estado:** completado y verificado; pipeline de plugins y primer consumidor Stripe implementados.
- **Referencia:** `spec.md`; documentación Payload en `../../docs/plugins/`.

## Estado actual

- `FlexiCmsConfig` representa la config efectiva; `FlexiCmsConfigInput` añade `plugins` solo en la entrada de `defineConfig` (`src/lib/flexi/types.ts`).
- `defineConfig` en `src/lib/flexi/index.ts` transforma en orden, elimina `plugins` de la config efectiva y registra bloques al final.
- FlexiCMS ya soporta puntos de composición concretos en la config: colecciones, globals, bloques, hooks, endpoints, email y upload adapters.
- `@flexicms/storage-s3` existe como adapter estructural de uploads (`packages/storage-s3/src/index.ts`); no es un plugin que transforme colecciones.
- La documentación de Payload incluye overview/build-your-own y una API avanzada marcada experimental. Solo se adopta como inspiración el patrón simple de transformación.

## Implementación y evidencia

1. Tipos públicos separados para entrada, plugin y config efectiva: `src/lib/flexi/types.ts`.
2. Pipeline sincrónico, ordenado y de una sola pasada: `src/lib/flexi/index.ts`.
3. Registro de bloques tras la composición: `src/lib/flexi/index.ts` y `scripts/plugins-test.ts`.
4. Composición/errores del core: `scripts/plugins-test.ts`.
5. Consumidor real sobre endpoints, rutas, firma, autorización y errores: `packages/plugin-stripe/src/plugin.test.ts`.

## Enfoque

1. Fijar el contrato mínimo `FlexiCmsPlugin` y el tipo de entrada/resultado de `defineConfig`.
2. Ejecutar plugins en orden, acumulando el resultado; cada plugin debe copiar las estructuras que modifica.
3. Registrar bloques desde la configuración ya transformada y devolver la config efectiva sin la lista `plugins`.
4. Añadir pruebas unitarias de composición, disabled en factory, errores y registro de bloques.
5. Validar el contrato con `@flexicms/plugin-stripe`, que compone endpoints existentes; S3 y Redirects quedan para fases posteriores.

## Decisiones

- Plugins explícitos, síncronos y declarados en `FlexiCmsConfigInput`; `FlexiCmsConfig` sigue describiendo solo la forma efectiva que consume el runtime.
- La factory y las opciones específicas pertenecen al paquete/plugin, no al core.
- No se mezcla configuración automáticamente: cada plugin devuelve una config completa y define sus reglas de conflicto.
- No se ejecuta código en runtime por registrar un plugin; sus efectos provienen de las superficies ya soportadas por FlexiCMS.
- `defineConfig` elimina la declaración `plugins` de la configuración efectiva para prevenir su exposición al runtime y dobles transformaciones accidentales.

## Riesgos

- Plugins que reemplazan arrays enteros pueden borrar extensiones previas; se requiere probar preservación y orden.
- La forma final de la configuración puede ser observada por código existente; separar el tipo de entrada evita exponer `plugins` en `req.config`.
- Side effects globales en `registerGlobalBlocks` requieren que el registro ocurra una sola vez sobre la config final.
- Un plugin no es una frontera de seguridad: endpoints/hooks/adapters que añade conservan las reglas de access del core.

## No incluido

`definePlugin`, orden numérico, registro tipado entre paquetes, inicializadores runtime, Admin components, carga automática y publicación pública de paquetes. Evidencia: `scripts/plugins-test.ts`, `packages/plugin-stripe/src/plugin.test.ts`, `pnpm typecheck` y `pnpm build`.
