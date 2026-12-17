# Spec Upload Field — FlexiCMS

- **Referencia:** `docs/fields/upload.md` (Payload).
- **Ámbito:** campo `upload` que referencia uno o más documentos de colecciones habilitadas para uploads. Puede crear un documento destino mediante el endpoint normal de uploads, pero no implementa por sí mismo storage/serving del binario; ver `../../upload/spec.md`.
- **Última actualización:** 2026-09-26
- **Estado:** tipos, validación, persistencia, populate y picker/modal implementados. La subida rápida captura campos requeridos con control compatible (escalares y `json`), bloquea los tipos complejos y `unique` con `hasMany` se rechaza en config. Los tipos requeridos complejos quedan como limitación documentada, no como trabajo pendiente.
- **Prerrequisitos:** `../common/spec.md`, `../relationship/spec.md`, `../../queries/depth/spec.md` y `../../upload/spec.md`.

## Contexto

En Payload, `type: 'upload'` es una referencia especial a una colección configurada con `upload: true`. FlexiCMS también lo mantiene como tipo nativo para tipado y UI, pero la capacidad que almacena/entrega archivos pertenece a la colección upload.

El field selecciona documentos existentes desde un modal y serializa sus IDs; también los puede popular mediante `depth`. El control ofrece “Seleccionar existente” y “Subir nuevo archivo”: la segunda acción abre un file picker con drag-and-drop y envía `file` + `_payload` al endpoint normal de create de la colección destino. No navega al formulario de colección ni duplica el pipeline de validación/storage/serving. Tras una creación válida, selecciona el documento automáticamente.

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

- Picker ofrece documentos desde las colecciones declaradas y filtra por access + `filterOptions`.
- El field permite tanto seleccionar uploads existentes como subir uno nuevo desde el propio control. Tras una subida correcta, el documento recién creado queda seleccionado automáticamente.
- La subida nueva usa el flujo normal de create de la colección destino, incluidos sus campos requeridos, `access.create`, hooks, validación, MIME, storage y procesamiento de imágenes. En destino polimórfico se elige primero la colección; con `hasMany`, puede añadirse más de un upload respetando `maxRows`.
- La acción de subida nueva solo está disponible si el usuario puede crear en el destino. El upload creado debe cumplir también `filterOptions`; una subida fallida o no elegible no añade una referencia al field.
- El listado de candidatos aparece solo dentro del modal de selección existente; no se renderiza como una galería inline en el formulario.
- La zona de subida permite elegir un archivo o arrastrarlo y respeta `mimeTypes` en el control; la validación real permanece server-side.
- Preview usa el objeto ya populado si está disponible, sin esperar la carga de candidatos; para valores que solo contienen ID se hidrata la referencia como fallback. La imagen se sirve mediante URL protegida y respeta `displayPreview`.
- Añadir/quitar un elemento cambia solo referencias; quitar una referencia no elimina el documento ni el archivo.
- Populate sigue `access.read` del destino y el `overrideAccess` de la operación Local API/REST; no concede acceso al archivo por sí mismo.

El modal solicita al endpoint de opciones los campos requeridos de la colección destino y los envía en `_payload` al create normal, que conserva hooks, access, validación, MIME y storage. La subida rápida admite campos escalares comunes (`text`, `slug`, `email`, `textarea`, `code`, `number`, `date`, `checkbox`, `select`, `radio`, `point`) más `json` con editor JSON, y aplanamiento de campos requeridos dentro de grupos/layouts.

Si queda un campo requerido de tipo `array`, `blocks`, `group`, `relationship` o `upload`, la subida rápida **se bloquea**: no se ofrece ningún control (tampoco un textarea JSON), el modal muestra el motivo por campo y dirige al usuario a crear el documento desde su colección y seleccionarlo después en el picker. El bloqueo es explícito y no envía un `_payload` incompleto al create del destino.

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
- [x] Picker Admin en modal ofrece búsqueda/selección existente, `filterOptions`, preview, multi-select, límites y sorting.
- [x] La subida nueva usa el create REST normal, respeta `access.create` y el pipeline de validación/hooks/MIME/storage, comprueba `filterOptions` antes de añadir la referencia y selecciona automáticamente los documentos elegibles.
- [x] El contrato del field no duplica create/storage/serving de `../../upload/spec.md`; reutiliza su pipeline.
- [x] Capturar y enviar en `_payload` los campos requeridos con control compatible de la colección destino (`json` con editor JSON).
- [x] Bloquear la subida rápida cuando queda un campo requerido `array`, `blocks`, `group`, `relationship` o `upload`, con aviso por campo que dirige a crear el documento desde su colección.
- [x] Definir/restringir `unique` con `hasMany` en `validateConfig`; `unique: true` junto a `hasMany: true` es inválido.
- [x] Tests de integración Local API (`pnpm test:upload-field:local-api`): persistencia single/polimórfica/`hasMany`, `minRows`/`maxRows`, `filterOptions` por operación, lectura denegada del destino, `update` por `id` y por `where`, globals y borrado de referencia sin tocar storage.
- [x] Tests HTTP (`pnpm test:upload-field:http`): endpoint de opciones con `Where` y función por operación, `createFields`, `canCreate` por `access.create`, `displayPreview` del field, `validateSelected`, búsqueda, previews, subida rápida con hooks y acceso denegado, y serving con `?size=`. Sin navegador: el comportamiento visual del picker queda cubierto por los checks de compilación del componente.

## Desviaciones/decisiones de FlexiCMS

- `upload` se mantiene como tipo nativo de FlexiCMS en vez de tratarlo internamente solo como `relationship`.
- Los IDs son strings UUID; no se incorpora otro ID type.
- La carga binaria y el access a su URL están separados del valor del field.
- Los tipos requeridos complejos no tienen control en la subida rápida: se bloquean en lugar de editarlos como JSON, y su creación sigue siendo responsibility de la colección destino.
- El populate de uploads dentro de `group`/`array`/`blocks`/`richText` reutiliza el mismo motor que `relationship`; `maxDepth` sigue con default `0` (el campo conserva el ID salvo que se configure `maxDepth > 0`).
