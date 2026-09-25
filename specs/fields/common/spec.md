# Spec Fields (Common) — FlexiCMS

- **Referencia:** `docs/fields/overview.md` y `docs/fields/*` (Payload)
- **Ámbito:** infraestructura transversal de campos: modelo de tipos, opciones comunes por capa (BD, servidor, admin/cliente), contrato de serialización config→admin, `condition`, `validate`, `defaultValue`, y `hooks`/`access` como requisitos pendientes.
- **Última actualización:** 2026-09-19

## Contexto

Los campos definen el esquema de los documentos en la BD y generan la UI del Admin. Hoy `CollectionField` es una única interfaz plana en `src/lib/flexi/types.ts`. Esta spec define el modelo de datos común a todos los tipos de campo y la comunicación con el Admin.

Casi todos los campos comparten las mismas opciones. Las opciones específicas de cada tipo se documentan en su spec per-field (ej. `../text/spec.md`).

## Requisitos

### R1 — Modelo de tipos

Unión discriminada de campos. Todos los data fields extienden `FieldBase`:

```ts
type Field =
	| TextField          // type 'text'
	| TextareaField      // type 'textarea'
	| SlugField          // type 'slug'
	| UploadField        // type 'upload'
	| CheckboxField      // type 'checkbox'
	| NumberField        // type 'number'
	| DateField          // type 'date'
	| RelationshipField  // type 'relationship'
	| EmailField         // type 'email'
	| CodeField          // type 'code'
	| JsonField          // type 'json'
	| RadioField         // type 'radio'
	| SelectField        // type 'select'
	| PointField         // type 'point'
	| RichTextField      // type 'richText'
	| ArrayField         // type 'array'
	| BlocksField        // type 'blocks'
	| TabsField          // type 'tabs'
	| RowField           // type 'row'
	| CollapsibleField   // type 'collapsible'
	| GroupField         // type 'group'
	| UIField            // type 'ui'
	| JoinField;         // type 'join'
```

- **R1.1** `Collection` y `Global` pasan de `fields: CollectionField[]` a `fields: Field[]`. `CollectionField` se elimina o queda como alias obsoleto.
- **R1.2** `textarea` reutiliza el comportamiento de `text` (misma validación; solo cambia el input a multilínea y sus opciones admin). No tiene spec propia; vive en `../text/spec.md`.
- **R1.3** `slug` y `upload` son tipos nativos de FlexiCMS, no helpers como en Payload (en Payload: helper `slugField()` y colección `upload`). `slug` agrupa campo origen + generación de slug; `upload` referencia documentos de colecciones con uploads y su binario pertenece al sistema de `specs/upload/spec.md`.
- **R1.4** `relationship` y `upload` admiten `relationTo`, `hasMany` y `maxDepth`; `upload` solo puede apuntar a colecciones con uploads habilitados y añade `filterOptions`, `displayPreview` y límites de filas para multi-upload (ver `../upload/spec.md`). `hasMany` también existe en `select` y `number`.
- **R1.5** `email` es variante validada de `text`; `code`/`json` son variantes de `textarea` con monospace/syntax highlight; `checkbox` es un booleano con UI de toggle; `date` y `datetime` son el mismo tipo FlexiCMS (timestamp).
- **R1.6** El mapa de campos → spec per-field → docs está en R10.

### R2 — Opciones comunes por capa

| Capa | Opción | Notas |
| --- | --- | --- |
| BD | `index` | Índice de BD para queries frecuentes. |
| BD | `unique` | Índice único a nivel de BD. |
| BD / validación | `required` | Afecta validación (server + cliente) y el esquema de BD. |
| Campo | `name` | Clave del campo; requerida en todos los data fields. |
| Admin / cliente | `label` | Default `name`. |
| Admin / cliente | `defaultValue` (plano) | Valor por defecto estático; se aplica en `create` (server) y como prefill del form (cliente). |
| Admin / cliente | `admin` | `description`, `condition`, `readOnly`, `hidden`, `disabled`, `width`, `position`, `style`, `className` + opciones por tipo. |
| Cliente + server | `validate` | Función serializada a string; se ejecuta en cliente (onChange/submit) y server (create/update). |
| API-level | `hidden` | Oculta el campo de las respuestas de la API y del Admin. |
| Server-only (pendiente) | `hooks` | `beforeValidate`/`beforeChange`/`afterChange`/`beforeRead`/`afterRead`. Firmas documentadas; ejecución pendiente de la capa de operaciones. |
| Server-only (implementado server-side) | `access` | `create`/`read`/`update`. Enforcement en `/api/*` según `../access-control/spec.md`; reflejo en el Admin pendiente. |

### R3 — Contrato de serialización config→Admin

- **R3.1** `sanitizeFields(fields): Field[]` materializa defaults (`label ??= name`, `required ??= false`, `index ??= false`, `unique ??= false`) y valida la config (reutiliza reglas de `validateConfig`).
- **R3.2** `toClientField(field): ClientField` devuelve un objeto 100% JSON-serializable (whitelist de props) que se pasa al Admin. El Admin **nunca** recibe `hooks`/`access` ni valores no serializables.
- **R3.3** Las funciones `condition`, `validate` y `defaultValue` (formato función) se serializan con `fn.toString()`; en el cliente se rehidratan con `new Function('return (' + source + ')')()`.
- **R3.4** La generación de `slug` (campo origen + slugify) se resuelve del lado servidor; el soporte cliente de regeneración dinámica se documenta en su spec per-field.

### R4 — Condition (lógica condicional)

- **R4.1** Propiedad `admin.condition?: (data, siblingData, ctx) => boolean`.
- **R4.2** Args: `data` (documento completo), `siblingData` (solo hermanos del campo), `ctx = { operation, path, user }`.
- **R4.3** Se evalúa en el cliente de forma reactiva: al cambiar `data`/`siblingData` se reevalúa y el campo se muestra u oculta.
- **R4.4** Requiere un store global del form con `data` y `siblingData` por contexto (path), es decir, el renderizador de campos ya implementado (Fase UI).

### R5 — Validate

- **R5.1** Propiedad `validate?: (value, ctx) => true | string`.
- **R5.2** `ctx`: `{ data, siblingData, operation, path, id, req?, event }`.
- **R5.3** Retorna `true` o un mensaje de error. `event` distingue `onChange`/`submit` para validaciones caras.
- **R5.4** Ejecución: server en create/update (fuente de verdad) y cliente en el form para UX.
- **R5.5** La validación default del tipo (ej. `minLength`/`maxLength` en text) puede reutilizarse desde un `validate` custom.

### R6 — defaultValue

- **R6.1** Estático, o función `({ user, locale, req }) => value`.
- **R6.2** Server: se aplica en `create` cuando el campo no viene en el body.
- **R6.3** Cliente: prefill inicial del form cuando no hay valor.

### R7 — Hooks y access

- **R7.1** `hooks: { beforeValidate?, beforeChange?, afterChange?, beforeRead?, afterRead? }[]`, cada hook es `({ data, siblingData, value, operation, id, req }) => any`. **Pendiente** de la capa de operaciones.
- **R7.2** `access: { create?, read?, update? }`, cada fn es `({ req, id?, data, siblingData, doc? }) => boolean | Where` — contrato canónico en `../access-control/spec.md` (A1/A3/A6), fiel a Payload: `read` recibe `id`, `doc` y `siblingData`; create/update reciben `data`.
- **R7.3** En el Admin, `access.read === false` oculta el campo y `!update` lo deja readOnly. Pendiente del Admin Panel (el enforcement server-side ya está implementado).

> **Implementado (server-side):** `access` de campo con `boolean | Where` en `src/lib/access/` (`filterFieldsByAccess`/`stripFieldAccess`), aplicado en `/api/*` — ver `../access-control/`. **Pendiente:** `hooks` (capa de operaciones) y el reflejo visual en el Admin.

### R8 — Opciones pendientes por dependencia

| Opción | Dependencia |
| --- | --- |
| `localized` | i18n / localización. |
| `saveToJWT` | auth + JWT. |
| `virtual` | capa de read / hooks. |
| `admin.disableListColumn` / `disableListFilter` / `disableBulkEdit` / `disableGroupBy` | List View. |
| Diff / versionado | capa de versionado. |
| `hasMany` / `minRows` / `maxRows` en `text` | decisión de scope (text como array). |
| subida real de archivos en colecciones con `upload` | `specs/upload/spec.md` (REST + Local API + storage adapters). |
| `filterOptions` (relationship) | UI de filtrado de opciones / endpoint de candidatos. `blocks` ya está implementado. |
| `blockReferences` (blocks) | Implementado para bloques definidos a nivel global; queda pendiente únicamente su integración con `richText`. |
| queries geo (`point`) | capa de queries (near/within). |
| editor rich text (`richText`) | integración de editor (Lexical u otro) + blocks. |

### R9 — Fuera de scope

- `typescriptSchema` y generación de tipos.
- `custom` (metadatos libres).
- `admin.components.*` (reemplazo de Field/Cell/Label/Error/Description/afterInput/beforeInput/Diff) — confirmado como fuera de scope (decisión 2026-09-18). También incluye `admin.components.Block`/`Label`/`images` de blocks y los componentes de Lexical custom.

### R10 — Mapa de campos y specs per-field

| Campo | Spec per-field | Docs de referencia | Estado 2026-09-18 | Notas |
| --- | --- | --- | --- | --- |
| `text` | `../text/` | `text.md`, `textarea.md` | ✅ banco de pruebas (common Fases 1-6) | banco de pruebas de infra común |
| `textarea` | dentro de `text` | `textarea.md` | ✅ banco de pruebas | variante multilínea |
| `slug` | `../slug/` | `text.md` (Slug Field) | ✅ nativo | flag `{name}_generateSlug` |
| `upload` | `../upload/` | `upload.md` | ⚠️ placeholder | referencia/picker pendientes; sistema binario en `specs/upload/` |
| `checkbox` | `../checkbox/` | `checkbox.md` | ✅ (2026-09-19) | renombrado `boolean`; required presencia |
| `number` | `../number/` | `number.md` | ✅ (2026-09-19) | min/max/step; `hasMany` pendiente |
| `date` | `../date/` | `date.md` | ✅ (2026-09-19) | validación formato; picker pendiente |
| `email` | `../email/` | `email.md` | ✅ (2026-09-19) | Oleada A |
| `code` | `../code/` | `code.md` | ✅ (2026-09-19) | Oleada A; `admin.language` |
| `json` | `../json/` | `json.md` | ✅ (2026-09-19) | Oleada A |
| `radio` | `../radio/` | `radio.md` | ✅ (2026-09-19) | Oleada A; `admin.layout` |
| `select` | `../select/` | `select.md` | ✅ (2026-09-19) | Oleada A; single + `hasMany`; `isSearchable` pendiente |
| `point` | `../point/` | `point.md` | ❌ | geo queries pendientes |
| `richText` | `../rich-text/` | `rich-text.md` | ❌ | editor pendiente |
| `relationship` | `../relationship/` | `relationship.md` | ⚠️ tipo (ex-`relation`) | |
| `array` | `../array/` | `array.md` | ✅ núcleo implementado | mejoras específicas pendientes |
| `blocks` | `../blocks/` | `blocks.md` | ⚠️ núcleo implementado | integración con `richText` pendiente |
| `group` | `../group/` | `group.md` | ✅ implementado | layout avanzado pendiente |
| `tabs` | `../tabs/` | `tabs.md` | ✅ núcleo (2026-09-23) | tab nombrada → `group` sintético; tab anónima → plana; UI pestañas pendiente |
| `row` | `../row/` | `row.md` | ✅ (2026-09-23) | transparente a datos; campos planos con paths normales |
| `collapsible` | `../collapsible/` | `collapsible.md` | ✅ (2026-09-23) | transparente a datos + `initCollapsed` |
| `ui` | `../ui/` | `ui.md` | ❌ | solo presentación |
| `join` | `../join/` | `join.md` | ✅ implementado | resuelto en la Local API (`resolveJoins`) |
| `default-fields` | `../default-fields/` | `default-fields.md` | ⚠️ parcial (`id`/`createdAt`/`updatedAt`) | |

Todas las specs per-field comparten la infraestructura de `common/` y los mismos **pendientes transversales**:

- `localized` → capa de i18n (no implementado).
- `hooks` per-field → capa de operaciones (no implementado; firmas en R7).
- `admin.components.*`, `virtual`, `custom`, `typescriptSchema`, `graphQL.*` → fuera de scope / pendientes (R9/R8).
- `access` per-field → enforcement server-side ✅ en `src/lib/access/`; reflejo en el Admin pendiente.

## Criterios de aceptación (Definition of Done)

- [x] R1: unión discriminada completa (23 tipos) en `types.ts`; adaptadores y helpers actualizados.
- [x] R2: opciones comunes tipadas en `FieldBase` y `AdminField`; opciones admin por tipo (`TextAdminOptions`/`TextareaAdminOptions`).
- [x] R3: `sanitizeFields` + `toClientField` + serialización/rehidratación de funciones (`src/lib/flexi/client-field.ts`); wiring en `form-meta.ts` y página global.
- [x] R4: `condition` reactiva en el Admin para campos planos (colección y global). ⚠️ Anidada pendiente del renderizador de `array`/`blocks`/`group`.
- [x] R5: `validate` cliente + servidor (default por tipo + custom, con `event`). Server = fuente de verdad (`/api/*`).
- [x] R6: `defaultValue` estático/función en create y en el form.
- [x] R7: `access` de campo implementado server-side (`src/lib/access/`, `../access-control/`); firmas de `hooks` documentadas, ejecución **pendiente** de capa de operaciones; reflejo en el Admin pendiente.
- [x] R8/R9: opciones listadas como pendientes o fuera de scope.
- [x] Renombrado `image→upload`, `relation→relationship`, `boolean→checkbox`, `datetime→date` aplicado en todo el código.
- [x] R10: specs per-field creadas para todos los campos documentados (2026-09-18).

## Desviaciones globales del contrato

- **Nombres de campos:** FlexiCMS es fiel a Payload salvo `slug` y `upload`, que aquí son tipos nativos (Payload usa el helper `slugField()` y un campo compuesto para uploads).
- **Serialización:** los campos que viajan al Admin (contrato `clientField`) son los únicos soportados; no hay código de usuario ejecutándose en el servidor desde la config del Admin.
- **Fechas:** `date` almacena un timestamp (igual que Payload); en BD postgres `TIMESTAMPTZ`, en mongo `date`.
- **IDs/columnas:** convención camelCase (`createdAt`, `updatedAt`) e IDs string (UUID), como en el resto de FlexiCMS.