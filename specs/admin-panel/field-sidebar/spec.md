# Spec Posición de campos en el sidebar del Admin — FlexiCMS

- **Referencia:** [`../../../docs/fields/overview.md`](../../../docs/fields/overview.md), opción `admin.position` de Payload (concepto, adaptado a FlexiCMS).
- **Ámbito:** ubicar campos raíz del formulario de colección (`DocForm.svelte`) en el área principal o en un sidebar a la derecha, tanto en create como en edit.
- **Última actualización:** 2026-12-26
- **Estado:** ✅ Implementado y verificado, incluida QA visual responsive en navegador (2026-12-26).
- **Depende de:** [`../collection-form/`](../collection-form/) y [`../../fields/common/`](../../fields/common/).

## Contexto

`DocForm.svelte` recibe los campos de formulario y actualmente los representa en un único flujo. La metadata `FormFieldMeta` no expone `admin.position`, por lo que el formulario no puede distribuirlos por columna.

La configuración de campos ya declara `position` como `'left' | 'center' | 'right' | 'fill'` en `AdminField` y `ClientAdminField`, pero esos valores no son consumidos por el layout del Admin. Esta spec adopta para `admin.position` el contrato de Payload que se busca en el formulario: `'main' | 'sidebar'`.

## API propuesta

```ts
{
  name: 'slug',
  type: 'text',
  admin: {
    position: 'sidebar',
  },
}
```

`admin.position` es opcional. Si se omite, el campo pertenece a `main`, igual que si se declara `position: 'main'`. No hace falta añadir `position: 'main'` a los campos existentes.

## Requisitos

### AS1 — Contrato de `admin.position`

- **AS1.1** `AdminField.position` acepta `'main' | 'sidebar'` y sigue siendo opcional.
- **AS1.2** La ausencia de `admin.position` equivale a `'main'`; `'main'` explícito tiene el mismo resultado.
- **AS1.3** `'sidebar'` coloca el campo en el sidebar derecho del formulario de colección.
- **AS1.4** Los valores `'left' | 'center' | 'right' | 'fill'` dejan de formar parte del contrato de `admin.position`. No tenían efecto de layout en el Admin; no se preservan como alias.
- **AS1.5** `admin.position` solo afecta a la presentación del formulario. No modifica persistencia, validación, acceso ni serialización del documento.

### AS2 — Metadata serializable del formulario

- **AS2.1** `FormFieldMeta` representa `position?: 'main' | 'sidebar'`.
- **AS2.2** `toNestedFieldMeta` transfiere el valor escalar configurado a la metadata que recibe `DocForm`; no envía funciones ni configuración server-only.
- **AS2.3** La metadata puede conservar `position` omitido. El renderizador debe tratarlo como `main` sin exigir que se materialice en la configuración.
- **AS2.4** `toClientField` mantiene el valor en la whitelist serializable y el tipo de configuración y el del cliente comparten el mismo contrato.

### AS3 — Distribución de campos raíz

- **AS3.1** `DocForm.svelte` distribuye los campos raíz recibidos en dos listas visuales: `main` (posición omitida o explícitamente `'main'`) y `sidebar` (`'sidebar'`), conservando el orden declarado dentro de cada lista.
- **AS3.2** El área principal aparece a la izquierda y el sidebar a la derecha en pantallas anchas.
- **AS3.3** La partición se aplica solo a los elementos raíz de `fields`. Un contenedor raíz (`row`, `tabs`, `collapsible` u otro) se mueve como una unidad según su propia `admin.position`; sus hijos no se extraen de él.
- **AS3.4** En esta versión, `admin.position` de campos descendientes no los saca del contenedor ni determina la columna del formulario raíz.
- **AS3.5** El sidebar se representa como un `<aside>` con nombre accesible. Si no quedan campos de sidebar renderizables, no se presenta un `<aside>` vacío.
- **AS3.6** En una pantalla estrecha, las áreas pasan a una sola columna: primero `main` y después `sidebar`, sin desbordamiento horizontal.
- **AS3.7** El área de campos es la única que se divide en columnas. Los avisos, controles de upload y acciones existentes mantienen su comportamiento y se distribuyen en el ancho del formulario.

### AS4 — Integridad de datos y permisos

- **AS4.1** El layout no cambia `effectiveRoot`, el draft ni las listas usadas por inicialización, validación, serialización o envío. Todo campo procesable sigue participando exactamente una vez aunque se renderice en el sidebar.
- **AS4.2** `condition`, `renderable`, errores, access, read-only/disabled, autogeneración y handlers de input funcionan igual en ambas columnas.
- **AS4.3** Create, edit, save, upload, delete y duplicate conservan el comportamiento definido en `../collection-form/spec.md`.

### AS5 — Verificación

- **AS5.1** Pruebas de metadata cubren posición omitida, `'main'`, `'sidebar'` y el paso serializable de config a `FormFieldMeta`.
- **AS5.2** Pruebas de render verifican ubicación, orden, contenedor raíz indivisible y ausencia de sidebar vacío.
- **AS5.3** Verificación en navegador confirma sidebar a la derecha en escritorio y orden vertical en móvil.
- **AS5.4** Typecheck, build y pruebas existentes del formulario pasan sin regresiones de create/edit ni de access.

## Criterios de aceptación (Definition of Done)

- [x] AS1: contrato opcional `main | sidebar`; omitir la opción equivale a `main`.
- [x] AS2: `position` se transporta de forma tipada y serializable hasta el formulario.
- [x] AS3: los campos raíz se distribuyen en main y `<aside>` derecho; contenedores completos y CSS responsive.
- [x] AS4: validación, access, draft y operaciones CRUD/upload no cambian por la ubicación visual.
- [x] AS5: tests de metadata/render, QA visual responsive, typecheck y build en verde. *Evidencia QA navegador 2026-12-26 (producto `439f01bf…` en `templates/basic`): en escritorio 1920px `main` ocupa x=275 ancho=833 (borde derecho 1108) y `<aside aria-label="Sidebar fields">` x=1108 ancho=417 con Slug y Categories en la misma fila; en viewport 640px `gridTemplateColumns: 625px`, `main` y=‑192..2101 y `aside` y=2101 apilado debajo, `scrollWidth 625 <= innerWidth 640` sin overflow horizontal.*

## Fuera de alcance

- ~~Aplicar el posicionamiento a los formularios de globals (`GlobalView.svelte`).~~ **Cubierto** por la unificación: `GlobalView.svelte` delega en `DocForm` con `entity="global"` y hereda el mismo reparto main/sidebar.
- Extraer o redistribuir campos descendientes de `group`, `row`, `tabs`, `array`, `blocks` u otros contenedores.
- Posicionamiento configurable de acciones, avisos o controles de upload.
- Alineación de campos dentro de una fila, anchos (`admin.width`), estilos personalizados y componentes Admin.
- Cambios de esquema, API, base de datos o comportamiento de la Local API.

## Desviaciones del contrato de referencia

- FlexiCMS usa `defineConfig` y `admin.position` conserva su opcionalidad; la ausencia significa `main`.
- El contrato sustituye los valores tipados legacy `'left' | 'center' | 'right' | 'fill'`; no los mezcla con los valores de ubicación de Payload.
- La ubicación se limita a la lista raíz del formulario de colección para preservar la jerarquía de los campos anidados.
