# Configuración de navegación Admin — FlexiCMS

- **Referencia:** `docs/configuration/collections.md` y `docs/configuration/globals.md` (opciones `admin.group` y `admin.hidden`; inspiración conceptual de Payload).
- **Ámbito:** agrupación y visibilidad de enlaces de colecciones y globals en la navegación del Admin, incluida la protección de las rutas de Admin cuando `hidden` aplica.
- **Última actualización:** 2026-11-13
- **Estado:** implementado y verificado; tipos/validación, navegación compartida y protección SSR de rutas.
- **Fuera de alcance:** cobertura completa de las opciones de configuración de colecciones/globals; `preview`, `livePreview`, componentes Admin, permisos de API y cambios al acceso CRUD.

## Contexto y alcance

FlexiCMS presenta actualmente las colecciones y los globals en secciones separadas del sidebar. Esta spec incorpora las opciones `admin.group` y `admin.hidden` para ambos tipos de recurso. Los nombres de grupo tienen un espacio compartido: una colección y un global con el mismo nombre de grupo aparecen juntos.

La spec solo cubre estas dos opciones. Completarla no significa que el resto de las opciones descritas en los documentos de configuración esté soportado.

## Requisitos

### R1 — Configuración compartida

- **R1.1** Añadir un tipo reutilizable de opciones de navegación Admin y permitir `admin?: { group?: string | Record<string, string> | false; hidden?: boolean | ((user: Record<string, unknown> | null) => boolean) }` en la configuración de colecciones y globals.
- **R1.2** `group` acepta una etiqueta literal, una etiqueta localizada según el idioma del Admin, o `false`. No se interpreta como permiso ni como agrupación de datos.
- **R1.3** Los grupos son compartidos por tipo de recurso: una colección y un global con el mismo `group` localizado se muestran bajo el mismo encabezado. La resolución de idioma y fallback sigue la infraestructura de labels configurados del Admin.
- **R1.4** Si `group` se omite, el recurso permanece en la sección predeterminada de su tipo (Colecciones o Globals). Si es `false`, se omite el enlace de navegación; la ruta de Admin sigue accesible, sujeto a autenticación y access existentes.

### R2 — `hidden`

- **R2.1** `hidden: true` oculta el enlace y hace que las páginas de Admin del recurso se comporten como inexistentes, también ante acceso directo por URL.
- **R2.2** Si `hidden` es una función, se evalúa en el servidor para la petición actual, recibiendo el usuario actual o `null` si no hay usuario. Cuando devuelve `true`, se aplica R2.1; cuando devuelve `false`, el recurso permanece visible y enrutable.
- **R2.3** La evaluación de `hidden` se aplica de manera consistente a las rutas de listado, creación, edición, papelera (si existe) y global. No se envía la función al navegador ni se serializa en props de componentes cliente.
- **R2.4** `hidden` configura exclusivamente navegación/rutas del Admin: no altera endpoints REST, Local API, access control ni la autenticación. La autorización de esas superficies se rige por sus propios contratos.
- **R2.5** Un error al evaluar la función no debe revelar la página del recurso: se trata como oculto y se registra de forma compatible con el manejo de errores del servidor.

### R3 — Validación y compatibilidad

- **R3.1** Validar la forma de `group` y `hidden` durante la validación de configuración; rechazar valores no admitidos con un mensaje que identifique el slug y la propiedad.
- **R3.2** Si `group` es un mapa localizado, sus valores deben ser strings. Una traducción ausente usa el fallback de idioma del Admin y luego una etiqueta derivada del valor configurado disponible.
- **R3.3** Las configuraciones existentes sin estas propiedades conservan el comportamiento actual del sidebar.

## Definition of Done

- [x] R1: los tipos compartidos aceptan `group` y `hidden` tanto en colecciones como en globals.
- [x] R1.3–R1.4: el sidebar permite grupos comunes entre colecciones y globals, conserva secciones predeterminadas si no hay grupo y distingue `group: false` de `hidden`.
- [x] R2: `hidden` booleano y funcional se aplica por petición en SSR y protege todas las rutas Admin del recurso sin afectar las APIs.
- [x] R3: validación y fallback de idioma cubiertos por pruebas.
- [x] Pruebas verifican navegación mixta, acceso directo a rutas y compatibilidad de configuraciones existentes.
- [x] Typecheck, build y suites de Admin pertinentes pasan.

## Exclusiones explícitas

- Las otras opciones de configuración documentadas para Collections y Globals no quedan cubiertas por esta spec.
- `group: false` no equivale a `hidden`: solo quita el enlace y conserva la ruta.
- Ni `group` ni `hidden` son mecanismos de autorización de API o de datos.
