# Spec Upload Field — FlexiCMS

- **Referencia:** `docs/fields/upload.md` (Payload).
- **Ámbito:** campo `upload` que referencia uno o más documentos de colecciones habilitadas para uploads. No gestiona el binario; ver `../../upload/spec.md`.
- **Última actualización:** 2026-09-24
- **Estado:** el discriminante existe como placeholder; la referencia, populate y picker están pendientes.
- **Prerrequisitos:** `../common/spec.md`, `../relationship/spec.md`, `../../queries/depth/spec.md` y `../../upload/spec.md`.

## Contexto

En Payload, `type: 'upload'` es una referencia especial a una colección configurada con `upload: true`. FlexiCMS también lo mantiene como tipo nativo para tipado y UI, pero la capacidad que almacena/entrega archivos pertenece a la colección upload.

El field selecciona documentos de archivo existentes en Admin, serializa sus IDs y los puede popular mediante `depth`. La creación de un archivo sucede por el flujo de la colección upload (REST o Local API); no por el field referencial.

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
5. Persistencia sigue los formatos de `relationship`: ID simple, array de IDs, objeto(s) polimórficos. Las decisiones del adapter DB se documentan en `../relationship/spec.md` y no se duplica el motor de populate.
6. `unique` solo garantiza unicidad de la representación completa del field; con `hasMany`, su semántica debe validarse/restringirse durante `validateConfig`, no asumirse como unicidad por cada item.

### F5 — Admin y separación del upload real

- Picker ofrece documentos desde las colecciones declaradas y filtra por access + `filterOptions`.
- Preview usa `displayPreview` y la URL/thumbnail del documento upload, pero la descarga vuelve a pasar por el endpoint protegido de uploads.
- Añadir/quitar un elemento cambia solo referencias. Para subir un archivo nuevo, se usa el flujo de create de la colección upload; el Admin puede ofrecerlo como acción conveniente.
- Populate sigue `access.read` del destino y el `overrideAccess` de la operación Local API/REST; no concede acceso al archivo por sí mismo.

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

- [ ] `UploadField` en la unión con `relationTo`, `hasMany`, `minRows`, `maxRows`, `maxDepth`, `filterOptions` y `displayPreview`.
- [ ] `validateConfig` verifica slugs existentes y `upload` habilitado en todos los destinos.
- [ ] Casting/persistencia cubren single, polymorphic y hasMany con forma API estable.
- [ ] Populate reutiliza el motor existente y respeta access `read`.
- [ ] Picker Admin lista candidatos con `filterOptions`, preview y soporte de multi select.
- [ ] El contrato de selección no duplica create/storage/serving de `../../upload/spec.md`.

## Desviaciones/decisiones de FlexiCMS

- `upload` se mantiene como tipo nativo de FlexiCMS en vez de tratarlo internamente solo como `relationship`.
- Los IDs son strings UUID; no se incorpora otro ID type.
- La carga binaria y el access a su URL están separados del valor del field.
