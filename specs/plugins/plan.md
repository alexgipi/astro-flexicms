# Plan Plugins de configuración — FlexiCMS

- **Última actualización:** 2026-09-30
- **Estado:** propuesta; la configuración no tiene propiedad `plugins` y `defineConfig` aún no transforma la configuración. No hay implementación iniciada.
- **Referencia:** `spec.md`; documentación Payload en `../../docs/plugins/`.

## Estado actual

- `FlexiCmsConfig` vive en `src/lib/flexi/types.ts` y actualmente no declara plugins.
- `defineConfig` en `src/lib/flexi/index.ts` registra `config.blocks` y devuelve la misma configuración.
- FlexiCMS ya soporta puntos de composición concretos en la config: colecciones, globals, bloques, hooks, endpoints, email y upload adapters.
- `@flexicms/storage-s3` existe como adapter estructural de uploads (`packages/storage-s3/src/index.ts`); no es un plugin que transforme colecciones.
- La documentación de Payload incluye overview/build-your-own y una API avanzada marcada experimental. Solo se adopta como inspiración el patrón simple de transformación.

## Brechas frente al contrato

1. Añadir el tipo del plugin y la propiedad de configuración sin introducir imports runtime en los paquetes consumidores.
2. Implementar pipeline sincrónico, ordenado y de una sola pasada en `defineConfig`.
3. Asegurar que los bloques añadidos por plugins quedan registrados después de transformar la config.
4. Definir el objeto efectivo: la propiedad `plugins` es de configuración y se elimina antes de que consuma el runtime.
5. Probar composición e invariantes, incluidos errores; no habrá un deep-merge genérico que esconda conflictos.

## Enfoque

1. Fijar el contrato mínimo `FlexiCmsPlugin` y el tipo de entrada/resultado de `defineConfig`.
2. Ejecutar plugins en orden, acumulando el resultado y sin mutar la configuración original por defecto.
3. Registrar bloques desde la configuración ya transformada y devolver la config efectiva sin la lista `plugins`.
4. Añadir pruebas unitarias de composición, disabled en factory, errores y registro de bloques.
5. Validar el contrato con el plugin `storage-s3` y después probar integraciones adicionales.

## Decisiones

- Plugins explícitos, síncronos y declarados en la config; orden de array es el único orden en el MVP.
- La factory y las opciones específicas pertenecen al paquete/plugin, no al core.
- No se mezcla configuración automáticamente: cada plugin devuelve una config completa y define sus reglas de conflicto.
- No se ejecuta código en runtime por registrar un plugin; sus efectos provienen de las superficies ya soportadas por FlexiCMS.
- `defineConfig` elimina la declaración `plugins` de la configuración efectiva para prevenir su exposición al runtime y dobles transformaciones accidentales.

## Riesgos

- Plugins que reemplazan arrays enteros pueden borrar extensiones previas; se requiere probar preservación y orden.
- La forma final de la configuración puede ser observada por código existente; añadir el tipo debe ser compatible con callers actuales.
- Side effects globales en `registerGlobalBlocks` requieren que el registro ocurra una sola vez sobre la config final.
- Un plugin no es una frontera de seguridad: endpoints/hooks/adapters que añade conservan las reglas de access del core.

## No incluido

`definePlugin`, orden numérico, registro tipado entre paquetes, inicializadores runtime, Admin components, carga automática y publicación pública de paquetes.
