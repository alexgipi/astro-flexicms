# Spec Blocks Field — FlexiCMS

- **Referencia:** `docs/fields/blocks.md` (Payload)
- **Ámbito:** campo `blocks`: array ordenado de "bloques" (objetos con su propio esquema) para construir layouts flexibles. **Campo prioritario (decisión usuario 2026-09-18).**
- **Última actualización:** 2026-12-20
- **Prerrequisitos:** `specs/fields/common/spec.md`, `specs/fields/array/spec.md` (patrón array-row), y la Fase UI de campos (renderizador anidado `FieldWrapper`).

## Contexto

`blocks` es el campo más potente para contenido editorial: un array donde cada ítem es un "bloque" con su propio conjunto de campos. El editor mezcla bloques de distintos tipos en cualquier orden. Cada bloque guarda `blockType` (su `slug`) y opcionalmente `blockName` (etiqueta libre por bloque).

## Requisitos

### R1 — Tipo

```ts
interface BlocksField extends FieldBase {
	name: string;
	type: 'blocks';
}

interface Block {
	slug: string;       // se guarda en cada bloque como blockType
	fields: Field[];    // esquema anidado
	labels?: { singular: string; plural: string };
	admin?: { disableBlockName?: boolean; group?: string; images?: ... };
	dbName?: string;    // solo SQL adapters (no aplica a JSONB)
	interfaceName?: string; // fuera de scope (typescriptSchema, common R9)
	custom?: Record<string, unknown>;
}
```

- **R1.1** Valor en artefacto: `{ id: string; blockType: string; blockName?: string; ...campos }[]`; el `id` es un UUID v4 persistido por bloque.
- **R1.2** `blockType` = `slug` del bloque, obligatorio en cada ítem de salida.
- **R1.3** `blocks: Block[]` es **requerido** en el field (o equivalente vía `blockReferences`).
- **R1.4** Un campo vacío o ausente se representa como `[]`, nunca como `null` ni como objeto; PostgreSQL debe conservar esa forma en JSONB.

### R2 — Opciones específicas del field

| Opción | Aplica a | Default | Descripción |
| --- | --- | --- | --- |
| `blocks` | blocks | — | Array de `Block` con los tipos disponibles (requerido, salvo `blockReferences`). |
| `minRows` | blocks | — | Mínimo de ítems al validar. |
| `maxRows` | blocks | — | Máximo de ítems al validar. |
| `defaultValue` | blocks | — | Array de bloques. |
| `labels` | blocks | — | Labels singular/plural del campo. |
| `admin.initCollapsed` | blocks | `false` | Estado inicial de los bloques existentes al cargar. |
| `admin.insertCollapsed` | blocks | `false` | Estado inicial de los bloques nuevos al insertar; no hereda de `initCollapsed` ni del `initCollapsed` del bloque. |
| `admin.isSortable` | blocks | `true` | Permitir reordenar bloques. |
| `blockReferences` | blocks | — | `string[]` de slugs definidos a nivel config (los bloques se definen una vez y se referencian). |
| `filterOptions` | blocks | — | Función `({ siblingData }) => string[] \| true` que devuelve qué slugs están disponibles según contexto. |

_\* Obligatorio lo marcado._

### R3 — Opciones del bloque

| Opción | Aplica a | Default | Descripción |
| --- | --- | --- | --- |
| `slug` \* | block | — | Identificador; se persiste como `blockType`. |
| `fields` \* | block | — | Campos del bloque. |
| `labels` | block | — | `{ singular, plural }`; fallback al slug. |
| `admin.disableBlockName` | block | `false` | Oculta el input de `blockName`. |
| `admin.group` | block | — | Agrupa bloques en el drawer de añadir. |
| `admin.initCollapsed` | block | hereda del campo | Override del estado inicial del bloque al cargar (solo init; no afecta al insert). |
| `admin.images` | block | — | `icon`/`thumbnail` para el selector (fuera de scope inicial; common R9 custom components). |
| `dbName` | block | — | Solo adapters SQL (no aplica a JSONB). |

### R4 — Validación default

1. `required` → el array no está vacío.
2. `minRows`/`maxRows` → longitud del array dentro del rango.
3. Cada ítem: `blockType` ∈ slugs disponibles y los campos del bloque validados con sus propias reglas.
4. `filterOptions` → si un bloque presente ya no está permitido, error de validación al guardar.
5. `unique` en un campo **dentro** de un bloque crea índice único a nivel de colección (no por documento) — advertir en la config (mismo comportamiento que Payload).

### R5 — Comportamiento common aplicado

- `defaultValue`, `condition`, `hidden`, `access` → según common.
- Persistencia: **JSONB en postgres / array en mongo** bajo un único campo (desviación vs. Payload que normaliza en tablas por bloque).
- Cada bloque persiste un `id` UUID estable, preservado al editar/reordenar y regenerado al duplicar/pegar; las escrituras sin `id` lo generan en servidor (deduplicando) y los bloques antiguos lo reciben al siguiente guardado. El nodo `flexiBlock` de `richText` comparte el mismo contrato en `attrs.id`.
- `localized`, `hooks`, `virtual`, `custom`, `typescriptSchema`, `admin.components.*` → pendientes/fuera de scope (common R8/R9).

## Ejemplos

### Field con bloques Quote y CTA

```ts
const QuoteBlock: Block = {
	slug: 'quote',
	labels: { singular: 'Cita', plural: 'Citas' },
	fields: [
		{ name: 'quoteHeader', type: 'text', required: true },
		{ name: 'quoteText', type: 'textarea' },
	],
}

const CtaBlock: Block = {
	slug: 'cta',
	fields: [
		{ name: 'buttonText', type: 'text' },
		{ name: 'link', type: 'text' },
	],
}

{
	name: 'layout',
	type: 'blocks',
	minRows: 1,
	maxRows: 20,
	blocks: [QuoteBlock, CtaBlock],
}
```

### Con blockReferences (definidos a nivel config)

```ts
{
	name: 'content',
	type: 'blocks',
	blockReferences: ['TextBlock', 'GalleryBlock'],
	blocks: [], // vacío por compatibilidad
}
```

### Con filterOptions dinámico

```ts
{
	name: 'sections',
	type: 'blocks',
	blocks: [HeroBlock, TextBlock, GalleryBlock],
	filterOptions: ({ siblingData }) =>
		siblingData?.theme === 'landing' ? ['hero'] : true,
}
```

## Criterios de aceptación (Definition of Done)

- [x] `Block` y `BlocksField` definidos y tipados en la unión.
- [x] `id` persistido por bloque (UUID) con generación/estabilidad/deduplicación en servidor y Admin, extensible a `flexiBlock` de `richText` — `test/core/unit/row-ids.unit.spec.ts`, `test/core/integration/row-ids.int.spec.ts`.
- [x] Persistencia JSONB/mongo como array con `blockType`; casting normaliza ítems y `[]` hace round-trip como array también al publicar.
- [x] Validaciones: required, minRows/maxRows, blockType ∈ slugs, campos anidados, filterOptions.
- [x] Renderizador anidado de campos (los `fields` de cada bloque se renderizan con `FieldWrapper` recursivo).
- [x] Editor de bloques en el Admin: drawer de añadir, collapsibles por bloque (`initCollapsed` de campo con override `block.admin.initCollapsed` solo en init, e `insertCollapsed` de campo para altas nuevas, default `false`; + `blockName` editable en el header respetando `disableBlockName`), reordenar (`isSortable`).
- [x] `blockReferences` evaluados con sus implicaciones (singleton, access única).
- [ ] Validación manual del flujo completo en el Admin.
- [x] Integración con `richText` (bloques embebidos) ✅ (2026-12-16, `../rich-text/` R6): nodo `block` atom con el shape de una fila de `blocks` en `attrs`, NodeView que reusa `FieldRenderer`, validación de `blockType` y campos delegados por el mismo camino que las filas sueltas.

## Decisiones de UI

- El header de cada bloque (`.be-head`, siempre visible) contiene: toggle colapsar, título (label del bloque), input `blockName` y tools (↑↓⧉✕). El input `blockName` vive **en el header, al lado del título**, no dentro del cuerpo colapsable; así es editable incluso con el bloque colapsado y respeta `admin.disableBlockName`.
- Ancho del input `blockName`: auto con `field-sizing: content` + `min-width: 10ch` / `max-width: 20rem` (crece con el contenido hasta el máximo; el placeholder cuenta como contenido). En Firefox (sin `field-sizing`) degrada a ancho fijo del navegador — sin JS.

## Desviaciones del contrato

- **Persistencia**: Payload normaliza cada bloque en tablas SQL separadas (`dbName`); FlexiCMS guarda el array completo como `JSONB`/array en el propio documento (desviación consciente, simplifica el adaptador y no pierde datos).
- **`unique` dentro de bloque** = índice de colección (paridad con Payload).
- `blockReferences` implica bloques singleton idénticos en todos los usos y acceso evaluado una vez (paridad con Payload).
- `admin.images`, `admin.components.*` (Label/Block) y utilidades de Lexical quedan fuera de scope (common R9).
