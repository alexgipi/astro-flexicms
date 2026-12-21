# Spec Fields (Common) — FlexiCMS

- **Referencia:** `docs/fields/overview.md` y `docs/fields/*` (Payload)
- **Ámbito:** infraestructura transversal de campos: modelo de tipos, opciones comunes por capa (BD, servidor, admin/cliente), labels del Admin localizables, contrato de serialización config→admin, `condition`, `validate`, `defaultValue`, y `hooks`/`access`.
- **Última actualización:** 2026-12-20
- **Estado:** infraestructura común implementada (23 tipos, labels de campo localizables para el Admin, `condition`/`validate`/`defaultValue`, hooks de campo y `access` recursivo con reflejo en el Admin; `label` dinámico `({ data, path })` en `collapsible`, ver `../collapsible/` R1.1). `admin.position` main/sidebar está implementado y verificado en `../../admin-panel/field-sidebar/`. `localized` de valores de contenido está implementado en `../../configuration/localization/` (F1–F2: persistencia por locale, contenedores y casting). `admin.components.{Field,beforeInput,afterInput,Cell,Label,Error,Description}` está implementado en `../../custom-components/field-components/` (2026-12-16; antes en R9 como fuera de scope); solo queda el QA visual del ejemplo en esa spec. Pendientes transversales: layout (`width`), `virtual`, `Filter`/`Diff` y blocks/Lexical de `admin.components.*`, y `condition`/`validate` anidados. `richText` ya tiene editor y persistencia; le quedan validación, MongoDB, `editor.features` y la integración con `blocks` (ver R10).

## Contexto

Los campos definen el esquema de los documentos en la BD y generan la UI del Admin. `CollectionField` es un alias de la unión discriminada `Field` (`src/lib/flexi/types.ts`); cada tipo aporta sus opciones específicas sobre una base común (`FieldBase`). Esta spec define el modelo de datos común a todos los tipos de campo y la comunicación con el Admin.

Casi todos los campos comparten las mismas opciones. Las opciones específicas de cada tipo se documentan en su spec per-field (ej. `../text/spec.md`).

## Requisitos

### R1 — Modelo de tipos

Unión discriminada de campos. Todos los data fields extienden `FieldBase`:

```ts
type Field =
	| TextField          // type 'text'
	| TextareaField      // type 'textarea'
	| SlugFieldType      // type 'slug'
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
	| UIFieldType        // type 'ui' (name opcional; sin datos)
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
| Admin / cliente | `label` | String or language-code-to-string map; default `name`. The Admin resolves the active language, configured fallback language, then the field name. En `collapsible` admite además función serializada `({ data, path }) => ConfiguredLabel` (`../collapsible/` R1.1). |
| Admin / cliente | `defaultValue` (plano) | Valor por defecto estático; se aplica en `create` (server) y como prefill del form (cliente). |
| Admin / cliente | `admin` | `description`, `condition`, `readOnly`, `hidden`, `disabled`, `width`, `position`, `style`, `className` + opciones por tipo. |
| Cliente + server | `validate` | Función serializada a string; se ejecuta en cliente (onChange/submit) y server (create/update). |
| API-level | `hidden` | Oculta el campo de las respuestas de la API y del Admin. |
| Server-only (implementado) | `hooks` | `beforeValidate`/`beforeChange`/`afterChange`/`beforeRead`/`afterRead`. Ejecución en la capa de operaciones con recorrido recursivo de contenedores. |
| Server-only (implementado) | `access` | `create`/`read`/`update`. Enforcement recursivo en `/api/*` y Local API según `../access-control/spec.md`, con reflejo en el Admin (formularios y listado). |

La posición `admin.position?: 'main' | 'sidebar'` del formulario de colección está implementada según `../../admin-panel/field-sidebar/`; su ausencia equivale a `'main'`. No debe confundirse con la anchura de campos dentro de `row`.

### R3 — Contrato de serialización config→Admin

- **R3.1** `sanitizeFields(fields): Field[]` materializa defaults (`label ??= name`, `required ??= false`, `index ??= false`, `unique ??= false`) y valida la config (reutiliza reglas de `validateConfig`).
- **R3.2** `toClientField(field): ClientField` devuelve un objeto 100% JSON-serializable (whitelist de props) que se pasa al Admin. El Admin **nunca** recibe `hooks`/`access` ni valores no serializables.
- **R3.3** Las funciones `condition`, `validate`, `defaultValue` (formato función) y `label` de `collapsible` se serializan con `fn.toString()`; en el cliente se rehidratan con `new Function('return (' + source + ')')()`.
- **R3.4** La generación de `slug` se resuelve en el servidor; el `slugify` configurado también viaja serializado al Admin para que el botón Regenerar use la misma función (`../slug/spec.md` R6).
- **R3.5** `unique` puede ser **efectivo** y distinto del declarado: `disableUnique` en `slug` lo anula (`../slug/spec.md` R4bis). `toClientField` expone el valor efectivo, no el declarado.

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

- **R7.1** `hooks: { beforeValidate?, beforeChange?, afterChange?, beforeRead?, afterRead? }[]`, cada hook es `({ data, siblingData, value, operation, id, req }) => any`. **Implementado**: `src/lib/hooks/fields.ts` (`runFieldHooks`, recorrido recursivo de contenedores) invocado desde la capa de operaciones.
- **R7.2** `access: { create?, read?, update? }`, cada fn es `({ req, id?, data, siblingData, doc? }) => boolean | Where` — contrato canónico en `../access-control/spec.md` (A1/A3/A6), fiel a Payload: `read` recibe `id`, `doc` y `siblingData`; create/update reciben `data`. El enforcement es **recursivo**: los hijos de `group`/`array`/`blocks` y de los contenedores de layout evalúan su propio access con el `siblingData` de su nivel, y la decisión es por fila.
- **R7.3** En el Admin, `access.read === false` oculta el campo y `!update` lo deja readOnly. **Implementado** en todos los niveles: `buildFormMeta` calcula `allowedRead`/`allowedCreate`/`allowedUpdate` recursivamente (con el doc en edición para el `siblingData`) y los editores anidados aplican los flags vía `src/lib/admin/field-access.ts`; el listado aplica `stripFieldAccess` a las filas y excluye columnas denegadas.

> **Implementado:** `access` de campo con `boolean | Where` en `src/lib/access/` (`filterFieldsByAccess`/`stripFieldAccess`), aplicado en `/api/*` y en las Local API operations, de forma recursiva; `hooks` ejecutados en la capa de operaciones; reflejo en los formularios y el listado del Admin. `beforeDuplicate` accesible desde la Local API (operación `duplicate`/`duplicateFromID`, local-api L14.3).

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
| editor rich text (`richText`) | Tiptap/Svelte implementado con persistencia JSONB; pendiente `editor.features`, render fuera del Admin y nodos `block` embebidos. |

### R9 — Fuera de scope (parcialmente cerrado)

- ~~`typescriptSchema` y generación de tipos.~~ **Cerrado el 2026-12-12** en `../../typescript/generating-types/` (R2/R6/R9): generación desde la config efectiva, `typescript.schema` en `defineConfig`, `interfaceName` en campos estructurales y tipos de documentos en la Local API. Evidencia: `test/typescript/generate-types.unit.spec.ts`, `test/typescript/fixtures/flexicms-types.ts`.
- `custom` (metadatos libres).
- ~~`admin.components.Field`/`beforeInput`/`afterInput`.~~ **Implementados** vía import map y `FieldRenderer.svelte`; contrato propio en `../../custom-components/field-components/` (2026-12-14; sustituye la decisión de fuera de scope del 2026-09-18). `Field: false` desactiva el render del campo en el formulario (2026-12-18, paridad Payload; `isFieldRenderable` en `packages/core/src/admin/field-access.ts`).
- ~~`admin.components.Cell`/`Label`/`Error`/`Description`.~~ **Implementados** en `../../custom-components/field-components/` R8–R11 (2026-12-16; salen de este R9).
- `admin.components.Filter`/`Diff`, `admin.components.Block`/`Label`/`images` de blocks y componentes de Lexical custom: fuera de scope (decisión 2026-09-18, R9).

### R10 — Mapa de campos y specs per-field

| Campo | Spec per-field | Docs de referencia | Estado | Notas |
| --- | --- | --- | --- | --- |
| `text` | `../text/` | `text.md`, `textarea.md` | ✅ banco de pruebas (common Fases 1-6) | banco de pruebas de infra común |
| `textarea` | dentro de `text` | `textarea.md` | ✅ banco de pruebas | variante multilínea |
| `slug` | `../slug/` | `text.md` (Slug Field) | ✅ nativo (2026-09-27) | flag `{name}_locked`; `useAsSlug`/`slugify`/`lockName`/`disableUnique` + Lock/Unlock/Generate UI |
| `upload` | `../upload/` | `upload.md` | ✅ implementado | tipo/persistencia/populate + picker/modal; sistema binario en `../../upload/` |
| `checkbox` | `../checkbox/` | `checkbox.md` | ✅ (2026-09-19) | renombrado `boolean`; required presencia |
| `number` | `../number/` | `number.md` | ✅ (2026-09-19) | min/max/step; `hasMany` pendiente |
| `date` | `../date/` | `date.md` | ✅ (2026-09-19) | validación formato; picker pendiente |
| `email` | `../email/` | `email.md` | ✅ (2026-09-19) | Oleada A |
| `code` | `../code/` | `code.md` | ✅ (2026-09-19) | Oleada A; `admin.language` |
| `json` | `../json/` | `json.md` | ✅ (2026-09-19) | Oleada A |
| `radio` | `../radio/` | `radio.md` | ✅ (2026-09-19) | Oleada A; `admin.layout` |
| `select` | `../select/` | `select.md` | ✅ (2026-09-19) | Oleada A; single + `hasMany`; `isSearchable` pendiente |
| `point` | `../point/` | `point.md` | ✅ implementado (2026-09-27) | consultas geo en `../../queries/geo-operators/` y `../../queries/geo-nested/` |
| `richText` | `../rich-text/` | `rich-text.md` | ⚠️ editor + persistencia (2026-09-30) | formato ProseMirror (R2) y Admin (R5) implementados; validación/`required`, MongoDB, `editor.features`, render público y `blocks` pendientes |
| `relationship` | `../relationship/` | `relationship.md` | ✅ implementado (2026-09-27) | simple/polimórfico, `hasMany`, picker Admin; faltan pruebas HTTP/UI del picker y round-trip en PostgreSQL/MongoDB |
| `array` | `../array/` | `array.md` | ✅ núcleo implementado | mejoras específicas pendientes |
| `blocks` | `../blocks/` | `blocks.md` | ⚠️ núcleo implementado | integración con `richText` pendiente (Fase 6) |
| `group` | `../group/` | `group.md` | ✅ implementado | layout avanzado pendiente |
| `tabs` | `../tabs/` | `tabs.md` | ✅ núcleo (2026-09-23) | tab nombrada → `group` sintético; tab anónima → plana; UI pestañas pendiente |
| `row` | `../row/` | `row.md` | ✅ (2026-09-23) | transparente a datos; campos planos con paths normales |
| `collapsible` | `../collapsible/` | `collapsible.md` | ✅ (2026-09-23) | transparente a datos + `initCollapsed` |
| `ui` | `../ui/` | `ui.md` | ✅ (2026-09-27) | solo presentación; sin datos; HTML con allowlist |
| `join` | `../join/` | `join.md` | ✅ implementado | resuelto en la Local API (`resolveJoins`) |
| `default-fields` | `../default-fields/` | `default-fields.md` | ⚠️ parcial (`id`/`createdAt`/`updatedAt` + reservados ✅) | trash/drafts pendientes |

Todas las specs per-field comparten la infraestructura de `common/` y los mismos **pendientes transversales**:

- `localized` → **implementado** en `../../configuration/localization/` (F1–F2, 2026-11-27): persistencia por locale en todos los tipos con `name` (incluidos contenedores), casting locale-aware y columnas JSONB en PostgreSQL.
- `hooks` per-field → implementados en la capa de operaciones (R7), incluido `beforeDuplicate` desde la Local API.
- `admin.components.Field`/`beforeInput`/`afterInput`/`Cell`/`Label`/`Error`/`Description` → implementados en `../../custom-components/field-components/`; `Filter`/`Diff`, blocks/Lexical, `virtual`, `custom`, `graphQL.*` → fuera de scope / pendientes (R9/R8). `typescriptSchema` ya está cubierto por `../../typescript/generating-types/` (2026-12-12).
- `access` per-field → enforcement server-side **recursivo** ✅ y reflejo en el Admin ✅ (`src/lib/access/`, `../access-control/` E5–E8).

## Criterios de aceptación (Definition of Done)

- [x] R1: unión discriminada completa (23 tipos) en `types.ts`; adaptadores y helpers actualizados.
- [x] R2: opciones comunes tipadas en `FieldBase` y `AdminField`; `label` admite strings o mapas por idioma y el Admin aplica idioma/fallback. Opciones admin por tipo (`TextAdminOptions`/`TextareaAdminOptions`). Evidencia: `packages/core/src/flexi/types.ts`, `packages/core/src/flexi/labels.ts`.
- [x] R3: `sanitizeFields` + `toClientField` conservan labels localizados JSON-serializables junto a serialización/rehidratación de funciones (`packages/core/src/flexi/client-field.ts`); wiring en `form-meta.ts` y Admin. Evidencia adicional: `test/core/unit/collection-labels.unit.spec.ts`.
- [x] R4: `condition` reactiva en el Admin para campos planos (colección y global). ⚠️ Anidada pendiente del renderizador de `array`/`blocks`/`group`.
- [x] R5: `validate` cliente + servidor (default por tipo + custom, con `event`). Server = fuente de verdad (`/api/*`).
- [x] R6: `defaultValue` estático/función en create y en el form.
- [x] R7: `hooks` de campo ejecutados en la capa de operaciones; `access` de campo implementado de forma **recursiva** en `src/lib/access/` con reflejo en los formularios y el listado del Admin (`../access-control/` E5–E8). `beforeDuplicate` también desde la Local API (local-api L14.3).
- [x] R8/R9: opciones listadas como pendientes o fuera de scope; `typescriptSchema` cerrado por `../../typescript/generating-types/` (2026-12-12). Todos los slots `admin.components.*` de campo (`Field`/`beforeInput`/`afterInput`/`Cell`/`Label`/`Error`/`Description`) salen de R9 y se rigen por `../../custom-components/field-components/` (2026-12-16); `Filter`/`Diff` y blocks/Lexical permanecen fuera de alcance.
- [x] Renombrado `image→upload`, `relation→relationship`, `boolean→checkbox`, `datetime→date` aplicado en todo el código.
- [x] R10: specs per-field creadas para todos los campos documentados (2026-09-18).

## Desviaciones globales del contrato

- **Nombres de campos:** FlexiCMS es fiel a Payload salvo `slug` y `upload`, que aquí son tipos nativos (Payload usa el helper `slugField()` y un campo compuesto para uploads).
- **Serialización:** los campos que viajan al Admin (contrato `clientField`) son los únicos soportados; no hay código de usuario ejecutándose en el servidor desde la config del Admin.
- **Fechas:** `date` almacena un timestamp (igual que Payload); en BD postgres `TIMESTAMPTZ`, en mongo `date`.
- **IDs/columnas:** convención camelCase (`createdAt`, `updatedAt`) e IDs string (UUID), como en el resto de FlexiCMS.
