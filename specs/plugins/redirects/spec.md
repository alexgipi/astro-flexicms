# Spec Plugin Redirects — FlexiCMS

- **Referencia:** [`../../../docs/plugins/redirects.mdx`](../../../docs/plugins/redirects.mdx) (Payload CMS, adaptado a FlexiCMS).
- **Ámbito:** plugin configurable que añade una colección de reglas de redirección.
- **Última actualización:** 2026-09-30
- **Estado:** pendiente; el sistema de plugins está implementado, pero el paquete y la colección de Redirects no existen.
- **Depende de:** campos y colecciones core; sistema de plugins.

## Contexto

El plugin Redirects de Payload añade una colección para que el proyecto administre rutas de origen y destinos URL o documentos. No realiza la redirección en el frontend; la aplicación que consume los datos decide cuándo y cómo responder.

FlexiCMS debe adaptar el esquema a sus tipos de campo, permisos y configuración; `buildConfig`, los tipos Payload y su política de access no forman parte del API FlexiCMS.

## API propuesta

```ts
import { redirectsPlugin } from '@flexicms/plugin-redirects'

defineConfig({
  // ...
  plugins: [
    redirectsPlugin({
      collections: ['pages', 'posts'],
      enabled: true,
    }),
  ],
})
```

## Requisitos

### RDP1 — Factory y colección

- **RDP1.1** El package `@flexicms/plugin-redirects` exporta `redirectsPlugin(options)` como plugin de configuración.
- **RDP1.2** El plugin añade una colección con slug configurable `slug` (default `redirects`) y respeta las colecciones ya configuradas.
- **RDP1.3** `enabled` es opcional y default `true`; deshabilitado, no transforma la config.
- **RDP1.4** Si el slug de la colección ya existe, el plugin falla explícitamente salvo que el API incluya un modo documentado de override. No duplica colecciones.
- **RDP1.5** No reemplaza access, admin, endpoints ni propiedades de colección declaradas por el consumidor; sus `overrides` son explícitos y se combinan con una política definida.

### RDP2 — Selección de destinos y campos

- **RDP2.1** `collections: string[]` enumera los slugs que pueden seleccionarse como destino interno; todos deben existir al aplicar el plugin.
- **RDP2.2** La colección incluye un campo `from` de texto, requerido, indexado y único.
- **RDP2.3** El destino distingue entre referencia interna y URL externa/local mediante un grupo de campos tipados; la relación solo permite las colecciones declaradas.
- **RDP2.4** El status code es un `select` limitado a 301 (permanente) y 302 (temporal) en la primera versión.
- **RDP2.5** La colección permite extender/reemplazar los campos predeterminados mediante callback que recibe `defaultFields`, conservando campos base si el usuario los desea.
- **RDP2.6** Campos y valores siguen el contrato soportado por FlexiCMS; no se importan tipos de Payload.

### RDP3 — Seguridad y semántica

- **RDP3.1** El plugin no configura `read` público ni omite access; se aplican defaults y overrides de Access Control de FlexiCMS.
- **RDP3.2** El plugin almacena reglas; no añade middleware global, endpoints de resolución ni redirecciones automáticas de Astro.
- **RDP3.3** El campo `from` solo acepta rutas locales normalizadas (sin esquema/origen, traversal, backslash ni caracteres de control).
- **RDP3.4** Destinos custom admiten rutas relativas locales o URL `http:`/`https:`; se rechazan URLs protocol-relative (`//host`) y esquemas ejecutables (`javascript:`, `data:` y similares).
- **RDP3.5** La documentación explica que el consumidor debe consultar las reglas bajo su contexto de access y emitir una respuesta HTTP apropiada; una referencia interna no debe saltarse el access del documento destino.

### RDP4 — Verificación

- **RDP4.1** Tests verifican instalación de colección, campos, selección de relaciones, enabled, slug existente/inexistente, overrides y preservación de configuración.
- **RDP4.2** Tests de validación cubren rutas de origen/destino inválidas y evitan URLs con esquemas peligrosos.
- **RDP4.3** Tests confirman que no se instala endpoint/runtime de redirección y que el plugin no amplía access.

## Criterios de aceptación (Definition of Done)

- [ ] `@flexicms/plugin-redirects` compone una colección válida sobre el sistema de plugins.
- [ ] Schema, selección de colecciones, overrides y conflictos están implementados y probados.
- [ ] Normalización/validación de rutas impide traversal y esquemas peligrosos.
- [ ] Access sigue gobernado por FlexiCMS; no se crea serving público por defecto.
- [ ] La documentación distingue administrar reglas de ejecutar redirecciones en Astro.
- [ ] Typecheck, tests específicos, suite raíz y build pasan.

## Fuera de alcance

- Middleware de redirección automática, cache, importación desde servidor externo y reglas regex.
- Historial/versionado de reglas, analytics, locale y redirect chains.
- Edición de componentes Admin personalizados.
