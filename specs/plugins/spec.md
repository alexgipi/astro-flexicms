# Spec Plugins de configuración — FlexiCMS

- **Referencia:** `../../docs/plugins/overview.mdx`, `../../docs/plugins/build-your-own.mdx` y `../../docs/plugins/plugin-api.mdx` (Payload; inspiración, no contrato literal).
- **Ámbito:** API síncrona para declarar y aplicar plugins que transforman la configuración de FlexiCMS.
- **Última actualización:** 2026-09-30
- **Estado:** implementada y verificada; pipeline síncrono de configuración en `src/lib/flexi/index.ts`, consumido por `@flexicms/plugin-stripe`.
- **Depende de:** tipos y configuración core (`src/lib/flexi/types.ts`).
- **No depende de:** una arquitectura general de módulos runtime, plugins de Admin o carga dinámica.

## Contexto

FlexiCMS tiene extensiones puntuales —hooks, endpoints, adapters—, pero `FlexiCmsConfig` no declara `plugins` y no hay un contrato que permita empaquetar y componer esas extensiones. Esta spec establece el primer nivel: plugins explícitos de configuración aplicados durante `defineConfig`.

El primer nivel debe ser pequeño y determinista. Los plugins usan las capacidades existentes de FlexiCMS y no reciben acceso implícito al runtime o a secretos.

## Requisitos

### P1 — Contrato público

- **P1.1** La entrada pública de `defineConfig` acepta una lista opcional `plugins` de funciones transformadoras exportadas por los paquetes FlexiCMS. `FlexiCmsConfig` representa la configuración efectiva y no incluye esa propiedad.
- **P1.2** El contrato mínimo es síncrono: cada plugin recibe la configuración efectiva sin la propiedad `plugins` y devuelve esa configuración completa. Una fábrica puede aceptar opciones y producir esa función.
- **P1.3** El plugin recibe la configuración acumulada de los plugins previos; devuelve la configuración completa, no un patch que el core fusione de forma implícita.
- **P1.4** Las opciones de cada plugin se tipan y exportan desde su paquete. El core no requiere conocer los tipos específicos de proveedor.

Forma conceptual:

```ts
type FlexiCmsPluginConfig = FlexiCmsConfig
type FlexiCmsPlugin = (config: FlexiCmsPluginConfig) => FlexiCmsPluginConfig
type FlexiCmsConfigInput = FlexiCmsConfig & { plugins?: FlexiCmsPlugin[] }

defineConfig({
  name: 'site',
  db,
  collections: [],
  plugins: [myPlugin({ enabled: true })],
})
```

### P2 — Orden y momento de ejecución

- **P2.1** Los plugins se ejecutan sincrónicamente y en el orden declarado en `plugins`.
- **P2.2** Se ejecutan durante `defineConfig`, antes del registro global de bloques, para que los bloques añadidos por un plugin también se registren.
- **P2.3** El valor devuelto por un plugin es la entrada del siguiente. Tras el último plugin, `defineConfig` devuelve la configuración efectiva.
- **P2.4** `defineConfig` separa la lista `plugins` de la configuración base antes de ejecutar transformaciones. Cada plugin recibe la config acumulada sin la instrucción `plugins`; esta no se conserva en el objeto efectivo que consume el runtime.
- **P2.5** Si un plugin lanza una excepción, `defineConfig` no la oculta ni devuelve una configuración parcial; el error impide iniciar con esa configuración.

### P3 — Composición segura

- **P3.1** Los plugins deben devolver objetos nuevos para las estructuras que modifican y preservar las propiedades no relacionadas. El core no hace deep-merge genérico de colecciones, hooks, endpoints ni campos.
- **P3.2** Añadir elementos a arrays existentes requiere conservar explícitamente los elementos originales. La política de duplicados y conflictos se documenta por cada plugin.
- **P3.3** Un plugin que apunta a una colección/global inexistente o a un adapter ya configurado debe tener un comportamiento explícito y probado; no debe ignorar el conflicto silenciosamente.
- **P3.4** El core no desactiva Access Control, no expone buckets o URLs públicas, no cambia el adapter de uploads y no añade rutas salvo que un plugin configurado lo solicite explícitamente.
- **P3.5** La desactivación (`enabled: false`) pertenece a la factory del plugin y debe dejar intacta la configuración recibida.

### P4 — Alcance del primer nivel

- **P4.1** Los plugins pueden componer únicamente las superficies configurables que FlexiCMS ya soporte: colecciones, globals, bloques, hooks, endpoints, email y adapters.
- **P4.2** No se introduce carga por nombre, descubrimiento de paquetes, registro desde Admin ni ejecución de código descargado.
- **P4.3** No se introduce ciclo de vida runtime (`onInit`, shutdown, workers), comunicación entre plugins, `order` independiente del array, registro global de slugs ni Module Augmentation en esta fase.
- **P4.4** No se añaden puntos de extensión para componentes React/Svelte del Admin. Las extensiones Admin quedan para un contrato y spec propios.
- **P4.5** La configuración sigue siendo server-side; opciones secretas de proveedores no se serializan a documentos, respuestas API ni UI.

### P5 — Verificación

- **P5.1** Tests prueban orden, acumulación de transformaciones, configuración sin plugins, plugin desactivado, error lanzado y registro de bloques añadidos.
- **P5.2** Un plugin no puede mutar estructuras originales ajenas a su cambio intencionado.
- **P5.3** El typecheck cubre plugins simples y factories con opciones; build y tests existentes no deben tener regresiones.
- **P5.4** Al menos un plugin real del workspace valida composición sobre una superficie configurable existente antes de considerar estable la API.

## Criterios de aceptación (Definition of Done)

- [x] La entrada pública de `defineConfig` acepta y tipa plugins síncronos de transformación; la config efectiva no expone `plugins`.
- [x] `defineConfig` los ejecuta en orden, antes de registrar bloques, y propaga errores sin registrar config parcial.
- [x] Se verifica la composición sin deep merge implícito ni pérdida de propiedades no modificadas.
- [x] Las reglas de disabled, configuración incompatible y conflictos del plugin consumidor están documentadas y cubiertas por tests.
- [x] La superficie de plugin permanece server-side y no amplía Access Control implícitamente.
- [x] Typecheck, suites específicas, build y regresiones relevantes pasan.
- [x] Un plugin real del workspace consume el contrato; evidencia en `tasks.md` y `packages/plugin-stripe/src/plugin.test.ts`.

## Fuera de alcance

- API avanzada de Payload (`definePlugin`, `RegisteredPlugins`), que está documentada allí como experimental.
- Carga dinámica, instalación desde el Admin, lifecycle runtime, eventos, workers y registro de servicios.
- Extensiones visuales del Admin.
- Plugins concretos; se especifican en carpetas independientes.
