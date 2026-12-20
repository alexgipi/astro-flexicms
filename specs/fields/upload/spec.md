# Spec Upload Field — FlexiCMS

- **Referencia:** `docs/fields/upload.md` (Payload).
- **Ámbito:** campo `upload` que referencia uno o más documentos de colecciones habilitadas para uploads. Puede crear un documento destino mediante el endpoint normal de uploads, pero no implementa por sí mismo storage/serving del binario; ver `../../upload/spec.md`.
- **Última actualización:** 2026-12-18
- **Estado:** tipos, validación, persistencia, populate y UI Admin implementados. La UI sigue el estilo Payload: dropzone (`Create New` / `Choose from existing` / drag-and-drop), tarjeta de archivo seleccionado con preview/edit/quitar; `Create New` en `hasMany` abre `Add files` y un gestor de subida múltiple con sidebar, navegación, `Add file`, `Edit all`, validación/errores por archivo y guardado conjunto; `Edit` abre el `FormDrawer` reutilizando `DocForm`; `Choose from existing` abre un drawer a la derecha reutilizando el listado/grid de `CollectionView` (búsqueda, columnas, paginación, `filterOptions`, List/Grid) con selección por checkbox/fila/doble clic y sin acciones de borrado. `unique` con `hasMany` se rechaza en config.
- **Prerrequisitos:** `../common/spec.md`, `../relationship/spec.md`, `../../queries/depth/spec.md` y `../../upload/spec.md`.

## Contexto

En Payload, `type: 'upload'` es una referencia especial a una colección configurada con `upload: true`. FlexiCMS también lo mantiene como tipo nativo para tipado y UI, pero la capacidad que almacena/entrega archivos pertenece a la colección upload.

El field selecciona documentos existentes desde un drawer a la derecha con la tabla/grid de la colección destino y serializa sus IDs; también los puede popular mediante `depth`. El control ofrece “Create New”, “Choose from existing” y drag-and-drop de archivo: en destinos `hasMany`, `Create New` abre primero `Add files` y después un gestor de subida múltiple estilo Payload (sidebar de archivos, navegación `1 of N`, `Add file`, `Edit all`, formulario por archivo y errores/badges por archivo); en destino único abre el formulario normal de create de la colección destino en un `FormDrawer` (reutilizando `DocForm`). `Choose from existing` abre un drawer a la derecha con el listado de la colección (reutilizando `CollectionView` en modo picker); en selección múltiple los checkboxes representan los documentos elegidos (sin acciones de borrado), clic en fila/card selecciona y doble clic deselecciona; en selección única no hay checkboxes ni acciones. `Edit` abre el mismo `FormDrawer` en modo edición del documento seleccionado. No duplica el pipeline de validación/storage/serving y, tras crear o seleccionar, actualiza la referencia del field.

## Requisitos

### F1 — Tipo y cardinalidad

```ts
interface UploadField extends FieldBase {
  type: 'upload';
  relationTo: string | string[];
  hasMany?: boolean;
  minRows?: number;
  maxRows?: number;
  maxDepth?: number;
  filterOptions?: Where | ((args: {
    relationTo: string;
    id?: string;
    data: Record<string, unknown>;
    siblingData: Record<string, unknown>;
    operation: 'create' | 'update';
    req?: FlexiCmsRequest;
    path: string;
  }) => Where | boolean);
  displayPreview?: boolean;
}
```

- **F1.1** `relationTo` es requerido. Cada slug debe referirse a una colección declarada con `upload: true` o `upload: UploadConfig`.
- **F1.2** Un slug permite referencia a una sola colección; un array de slugs hace una relación polimórfica. Cada item polimórfico contiene el slug destino y su ID.
- **F1.3** `hasMany` default `false`. Sin `hasMany`, un valor es una referencia simple (`string | null`) o polimórfica (`{ relationTo, value } | null`). Con `hasMany`, los valores son arrays de IDs o arrays de `{ relationTo, value }` polimórficos.
- **F1.4** `minRows`/`maxRows` solo aplican con `hasMany`; limitan la cantidad de uploads cuando el valor está presente.
- **F1.5** `maxDepth` default `0`; por encima de cero, populate usa el motor común de `relationship`/depth y respeta `access.read` según `overrideAccess` de la operación.
- **F1.6** `UploadField` y la whitelist del union `ClientField` reflejan únicamente opciones serializables. `filterOptions` se evalúa en servidor; la función no se envía al Admin.
- **F1.7** El populate resuelve los fields upload del nivel superior y los anidados en contenedores de datos (`group`, `array`, `blocks` y bloques embebidos en `richText`), con la misma regla de `maxDepth` por campo. Los contenedores presentacionales (`row`, `collapsible` y `tabs` sin nombre) son transparentes, igual que en `relationship`; entrar en un contenedor no consume depth. Evidencia: `test/core/unit/nested-populate.unit.spec.ts`.

### F2 — Opciones específicas

| Opción | Default | Descripción |
| --- | --- | --- |
| `relationTo` * | — | Slug de una colección upload o array de slugs permitidos. |
| `hasMany` | `false` | Acepta más de un documento de archivo. |
| `minRows` / `maxRows` | — | Límites de selección cuando `hasMany: true`. |
| `maxDepth` | `0` | Profundidad máxima para populate del documento upload. |
| `filterOptions` | — | `Where` estático o función que filtra candidatos y se aplica también a la validación de entrada. |
| `displayPreview` | config de la colección | Habilita/deshabilita el preview para este field; override local de `Collection.upload.displayPreview`. |
| `admin.isSortable` | `true` con `hasMany` | Permite ordenar referencias múltiples, según soporte del renderer. |

_\* Requerido._

La opción común `access` sigue siendo el objeto `FieldBase.access`, no una lista de colecciones. El access control del documento/binario pertenece al upload collection y su ruta de archivo, no a una opción `access` especial del field.

### F3 — Filter options

- **F3.1** `filterOptions` acepta una query `Where` o una función server-side. La función recibe al menos `{ relationTo, id, data, siblingData, operation, req, path }`; `relationTo` identifica el destino actual en relaciones polimórficas.
- **F3.2** La condición se aplica tanto a las opciones que ofrece el picker como al valor enviado al guardar. Ocultar una opción solo en UI no constituye validación.
- **F3.3** En destino polimórfico, se aplica el filtro del destino seleccionado; cualquier slug/value fuera de `relationTo` se rechaza.
- **F3.4** `filterOptions` no reemplaza collection `access.read`; ambas restricciones deben cumplirse.

### F4 — Validación y persistencia

1. `validateConfig` exige `relationTo` válido y que todos los destinos sean colecciones upload.
2. El valor debe tener la forma acorde a `relationTo`/`hasMany`; IDs usan la convención string UUID de FlexiCMS.
3. `minRows`/`maxRows`, `required`, validación custom y `filterOptions` se aplican server-side en create/update.
4. La referencia debe resolver a un documento existente; con `overrideAccess: false`, el usuario debe tener permiso `read`. La política de referencia inválida sigue alineada con relationship y access control.
5. Persistencia sigue los formatos de `relationship`: ID simple, array de IDs, objeto(s) polimórficos. En PostgreSQL, un upload escalar `hasMany` usa `TEXT[]` y uno polimórfico usa `JSONB`; una columna legacy `TEXT` de un upload escalar `hasMany` se convierte con `pnpm db:migrate-hasmany-arrays`. Las demás decisiones del adapter DB se documentan en `../relationship/spec.md` y no se duplica el motor de populate.
- **F4.6** `unique` no es compatible con `hasMany: true` para fields `upload`: no se interpreta como unicidad por item ni de la representación completa del array. `validateConfig` rechaza explícitamente esta combinación.
- **F4.7** `create`/`update` por `id` lanzan `ValidationError` y no escriben nada cuando una referencia no resuelve. `update` por `where` evalúa la validación documento a documento y devuelve `{ docs, errors }`: los documentos con errores no se modifican y el resto del lote sí.

### F5 — Admin y separación del upload real

- Picker “Choose from existing” en drawer a la derecha reutilizando `CollectionView` (búsqueda, columnas, paginación, List/Grid) y aplicando access + `filterOptions`.
  - En selección única no muestra columna/checkbox de selección ni acciones.
  - En selección múltiple los checkboxes reflejan y modifican los documentos elegidos para el field; no hay acciones Duplicate/Delete ni borrado múltiple en el drawer. Clic en fila/card selecciona (borde azul + checkbox), doble clic deselecciona, y el checkbox/checkbox-all alterna la selección.
- `Create New` abre el `FormDrawer` create de la colección destino (`fieldType: 'upload'`) reutilizando `DocForm`; en destino `hasMany` abre primero `Add files` (múltiples archivos) y al continuar muestra el gestor de subida múltiple: sidebar `N Files to Upload` con miniatura, nombre, tamaño, quitar y `Add file`; navegación `1 of N` con flechas; `Edit all` para aplicar campos comunes; formulario por archivo con preview, rename, `Edit Image` (crop) y campos de la colección. Cada archivo valida sus campos: los inválidos se marcan en rojo en el sidebar con badge de errores por archivo y badge total `N Errors`; `Save` crea todos con el pipeline normal o no crea ninguno si la validación falla. `Edit` abre el mismo drawer en modo edit del documento seleccionado.
- El botón `Add file` del gestor abre un drawer anidado `Add files` encima para añadir más archivos a la cola.
- Tras una creación válida (única o múltiple), los documentos recién creados quedan seleccionados automáticamente en el field respetando `maxRows`.
- La creación usa el flujo normal de create de la colección destino, incluidos todos sus campos requeridos (también complejos), `access.create`, hooks, validación, MIME, storage y procesamiento de imágenes. En destino polimórfico se elige primero la colección; con `hasMany`, puede añadirse más de un upload respetando `maxRows`.
- La acción de creación solo está disponible si el usuario puede crear en el destino. El upload creado debe cumplir también `filterOptions`; una subida fallida o no elegible no añade una referencia al field.
- El listado de existentes aparece solo dentro del drawer de selección; no se renderiza como una galería inline en el formulario.
- El dropzone admite arrastrar y soltar archivos: abre `Create New` con esos archivos preseleccionados en el widget/formulario destino (en `hasMany`, abre el gestor múltiple con la cola preparada).
- Preview usa el objeto ya populado si está disponible, sin esperar la carga de candidatos; para valores que solo contienen ID se hidrata la referencia como fallback. La tarjeta seleccionada muestra thumbnail, nombre, metadatos (`tamaño — ancho x alto — mimeType`), acción Editar y quitar; la imagen se sirve mediante URL protegida y respeta `displayPreview`.
- Añadir/quitar un elemento cambia solo referencias; quitar una referencia (botón X) no elimina el documento ni el archivo.
- Populate sigue `access.read` del destino y el `overrideAccess` de la operación Local API/REST; no concede acceso al archivo por sí mismo.

El formulario de creación del drawer es el `DocForm` normal de la colección destino: recoge y valida todos sus campos (requeridos o no) y envía `file` + `_payload` al create normal, que conserva hooks, access, validación, MIME y storage. El endpoint de opciones conserva `createFields` como contrato HTTP para consumidores que lo soliciten, pero el campo ya no construye un formulario paralelo.

El filtro del field se comprueba después del create y antes de añadir la referencia.

## Ejemplos

### Upload simple

```ts
{
  name: 'heroImage',
  type: 'upload',
  relationTo: 'media',
  maxDepth: 1,
}
```

### Selección de una imagen

```ts
{
  name: 'ogImage',
  type: 'upload',
  relationTo: 'media',
  filterOptions: { mimeType: { contains: 'image/' } },
  displayPreview: true,
}
```

### Multi upload polimórfico

```ts
{
  name: 'downloads',
  type: 'upload',
  relationTo: ['images', 'documents', 'videos'],
  hasMany: true,
  minRows: 1,
  maxRows: 8,
  maxDepth: 1,
}
```

## Criterios de aceptación (Definition of Done)

- [x] `UploadField` en la unión con `relationTo`, `hasMany`, `minRows`, `maxRows`, `maxDepth`, `filterOptions` y `displayPreview`.
- [x] `validateConfig` verifica slugs existentes y `upload` habilitado en todos los destinos.
- [x] Casting y persistencia implementan las formas single, polimórfica y `hasMany` con IDs string.
- [x] Populate reutiliza el motor existente y respeta access `read`/depth; el formulario de edición Admin carga el objeto populado cuando está permitido.
- [x] Picker Admin en drawer a la derecha reutilizando `CollectionView`: búsqueda, `filterOptions`, preview, List/Grid, multi-select con checkboxes conectados a la selección del field, clic selecciona, doble clic deselecciona, single sin checkboxes y sin acciones/borrado en el picker.
- [x] La creación reutiliza el `FormDrawer`/`DocForm` normal de la colección destino (o bulk manager en `hasMany`), respeta `access.create` y el pipeline de validación/hooks/MIME/storage, comprueba `filterOptions` antes de añadir la referencia y selecciona automáticamente los documentos elegibles.
- [x] Bulk upload `hasMany`: `Add files` inicial, sidebar con cola de archivos, `Add file` en drawer anidado, navegación `1 of N`, `Edit all`, formulario/campos por archivo, errores en rojo + badges por archivo y total, guardado conjunto solo si todos validan.
- [x] Drag-and-drop de archivo(s) abre `Create New` con los archivos preseleccionados; `Edit` abre el drawer de edición del documento Media y refresca la tarjeta al guardar.
- [x] La tarjeta seleccionada muestra preview, metadatos, editar y quitar; las cards del grid usan un menú de acciones (`MoreActionsMenu`) en lugar de botones Duplicate/Delete directos.
- [x] El contrato del field no duplica create/storage/serving de `../../upload/spec.md`; reutiliza su pipeline.
- [x] La UI ya no captura campos requeridos en un modal paralelo: el `DocForm` del drawer soporta todo tipo de campo del destino (incluidos `array`, `blocks`, `group`, `relationship` y `upload`).
- [x] Definir/restringir `unique` con `hasMany` en `validateConfig`; `unique: true` junto a `hasMany: true` es inválido.
- [x] Tests de integración Local API (`pnpm test:upload-field:local-api`): persistencia single/polimórfica/`hasMany`, `minRows`/`maxRows`, `filterOptions` por operación, lectura denegada del destino, `update` por `id` y por `where`, globals y borrado de referencia sin tocar storage.
- [x] Tests HTTP (`pnpm test:upload-field:http`): endpoint de opciones con `Where` y función por operación, `createFields`, paginación para el picker drawer, `canCreate` por `access.create`, `displayPreview` del field, `validateSelected`, búsqueda, previews, subida rápida con hooks y acceso denegado, `related-form` `fieldType: 'upload'` create/edit, y serving con `?size=`. Sin navegador: los checks de compilación cubren `UploadReferenceField`, `UploadPickerDrawer` y `BulkUploadForm`; los flujos de drawers, picker, bulk upload, errores y guardado se validaron en navegador real.

## Desviaciones/decisiones de FlexiCMS

- `upload` se mantiene como tipo nativo de FlexiCMS en vez de tratarlo internamente solo como `relationship`.
- Los IDs son strings UUID; no se incorpora otro ID type.
- La carga binaria y el access a su URL están separados del valor del field.
- La UI Admin delega la creación/edición en el `DocForm` del `FormDrawer` en vez de mantener un modal de subida rápida paralelo; los tipos complejos se editan en el formulario normal de la colección destino.
- El populate de uploads dentro de `group`/`array`/`blocks`/`richText` reutiliza el mismo motor que `relationship`; `maxDepth` sigue con default `0` (el campo conserva el ID salvo que se configure `maxDepth > 0`).
