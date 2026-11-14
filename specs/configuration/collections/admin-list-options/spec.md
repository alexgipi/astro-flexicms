# Opciones del listado Admin de colecciones — FlexiCMS

- **Referencia:** `docs/configuration/collections.md` (opciones `admin.description` y `admin.pagination`; inspiración conceptual de Payload).
- **Ámbito:** texto descriptivo y opciones de tamaño de página del listado Admin de una colección.
- **Última actualización:** 2026-11-13
- **Estado:** implementado y verificado (R1–R3).
- **Fuera de alcance:** otras opciones de Collection Admin, opciones de Globals, paginación general de APIs/Local API, búsqueda y filtros.

## Contexto y alcance

FlexiCMS ya tiene un listado Admin de colecciones con paginación, selector de tamaño y parámetros `page`/`limit`. Esta spec configura ese comportamiento por colección y añade su descripción. No vuelve a especificar el contrato general de paginación de consultas ni implica soporte para las demás opciones documentadas de Collection.

## Requisitos

### R1 — `admin.description`

- **R1.1** Añadir `description?: ConfiguredLabel` a las opciones Admin de Collection, aceptando texto literal o mapa de idioma a texto, consistente con los labels configurados existentes en FlexiCMS.
- **R1.2** Mostrar la descripción debajo del encabezado/label de la colección en su List View Admin, incluyendo la vista de tabla y la vista de grid si aplica.
- **R1.3** Resolver mapas localizados con el idioma y fallback configurados para la interfaz Admin. Si no hay descripción, no renderizar un espacio o elemento vacío.
- **R1.4** La descripción es texto plano; no interpreta HTML ni Markdown y no altera labels, breadcrumbs, metadata ni páginas de edición.

### R2 — `admin.pagination`

- **R2.1** Añadir `pagination?: { defaultLimit?: number; limits?: number[] }` a las opciones Admin de Collection.
- **R2.2** `defaultLimit` debe ser un entero positivo. Su valor por defecto es `10`, conservando el comportamiento actual.
- **R2.3** `limits`, cuando se proporciona, debe ser una lista no vacía de enteros positivos sin duplicados y define las opciones que el editor puede elegir en `Per Page`. Si se omite, conservar las opciones actuales de FlexiCMS: `[5, 10, 25, 50, 100]`.
- **R2.4** Si `limits` está configurado, `defaultLimit` debe pertenecer a esa lista; si `defaultLimit` se omite, usar `10` cuando esté en `limits`, o el primer valor configurado en caso contrario.
- **R2.5** SSR usa el `defaultLimit` resuelto cuando no hay un `?limit=` válido. Los parámetros `?page=` y `?limit=` existentes siguen siendo deep-linkables; valores de `limit` que no estén entre las opciones efectivas se normalizan al `defaultLimit`.
- **R2.6** El selector muestra únicamente `limits` efectivos. Cambiar el tamaño conserva el comportamiento actual del listado: volver a página 1, actualizar la URL y recargar los datos.
- **R2.7** La configuración solo afecta el listado Admin de esa colección; no cambia los defaults ni los límites aceptados por REST/Local API o por consultas de la aplicación.

### R3 — Validación y compatibilidad

- **R3.1** Validar tipos, rangos y coherencia de `admin.description` y `admin.pagination` durante la validación de configuración, con errores que identifiquen el slug y la ruta de opción.
- **R3.2** Una colección sin estas opciones conserva exactamente el comportamiento actual: sin descripción y paginación por defecto `10` con opciones `[5, 10, 25, 50, 100]`.

## Definition of Done

- [x] R1: descripción tipada, localizada y renderizada correctamente en vistas de lista y grid.
- [x] R2: `defaultLimit` y `limits` por colección controlan SSR, selector y deep-links con validación de valores.
- [x] R3: configuración inválida produce errores claros y configs existentes conservan los defaults actuales.
- [x] Pruebas cubren más de una colección con configuraciones distintas, ausencia de opciones, fallback de idioma y query params inválidos.
- [x] Las opciones no alteran contratos REST/Local API ni la paginación general.
- [x] Typecheck, build y suites de Admin pertinentes pasan.

## Exclusiones explícitas

- Completar esta spec no significa soportar todas las opciones de `docs/configuration/collections.md`.
- No incluye opciones de Globals ni una propiedad `description` de Global.
- No cambia paginación de API/Local API, búsqueda, filtros, papelera ni paginación de otras vistas salvo que se requiera para mantener coherente el List View definido arriba.
