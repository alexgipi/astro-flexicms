# Spec Array Field — FlexiCMS

- **Referencia:** `docs/fields/array.md` (Payload)
- **Ámbito:** campo `array`: lista ordenada de filas con el mismo esquema (`fields`). Base del motor de filas reutilizado por `blocks`.
- **Última actualización:** 2026-12-20
- **Prerrequisitos:** `specs/fields/common/spec.md` y la Fase UI de campos (renderizador anidado `FieldWrapper`).

## Contexto

`array` guarda un array de objetos donde cada objeto repite el mismo conjunto de `fields` (a diferencia de `blocks`, que permite mezclar esquemas). Casos típicos: galerías, FAQs, items de un currículum. En la BD se persiste como `JSONB` (postgres) / array de objetos (mongo).

## Requisitos

### R1 — Tipo

```ts
interface ArrayField extends FieldBase {
	name: string;
	type: 'array';
}
```

- **R1.1** Valor: `object[]`; cada fila persiste `{ id: string, ...campos }` (UUID v4).
- **R1.2** `fields: Field[]` es **requerido** (esquema de cada fila).
- **R1.3** Un campo vacío o ausente se representa como `[]`, nunca como `null` ni como objeto; PostgreSQL debe conservar esa forma en JSONB.

### R2 — Opciones específicas

| Opción | Aplica a | Default | Descripción |
| --- | --- | --- | --- |
| `fields` \* | array | — | Campos de cada fila (requerido). |
| `minRows` | array | — | Mínimo de filas (validación). |
| `maxRows` | array | — | Máximo de filas (validación). |
| `defaultValue` | array | — | Array de filas por defecto. |
| `labels` | array | — | `{ singular, plural }` para la UI. |
| `admin.initCollapsed` | array | `false` | Estado inicial de las filas existentes al cargar. |
| `admin.insertCollapsed` | array | `false` | Estado inicial de las filas nuevas al insertar; no hereda de `initCollapsed`. |
| `admin.isSortable` | array | `true` | Permitir reordenar filas. |
| `admin.addRowLabel` | array | — | Texto del botón "añadir fila". |
| `admin.rowLabel` | array | — | Label de cada fila: nombre de un campo de la fila o función `(row, index) => string`. *Extensión FlexiCMS* (Payload usa `admin.components.RowLabel`/React, fuera de scope common R9). |

### R3 — Validación default

1. `required` → el array no está vacío.
2. `minRows`/`maxRows` → longitud dentro del rango.
3. Cada fila valida sus propios `fields` (mismo pipeline que top-level, con path por fila: `gallery.0.url`).

### R4 — Comportamiento common aplicado

- Persistencia `JSONB` (postgres) / array (mongo).
- `defaultValue`, `condition`, `hidden`, `access` → según common.
- Cada fila tiene un `id` string persistido (UUID v4), estable en updates/reordenaciones y regenerado al duplicar/pegar; el cliente usa una `_key` efímera solo para el render. Las escrituras sin `id` (API/import) lo generan en servidor y deduplican colisiones; las filas antiguas sin `id` lo reciben al siguiente guardado.

## Ejemplos

### Básico

```ts
{
	name: 'gallery',
	type: 'array',
	labels: { singular: 'Imagen', plural: 'Imágenes' },
	minRows: 1,
	fields: [{ name: 'url', type: 'text', required: true }],
}
```

### Con maxRows

```ts
{
	name: 'faqs',
	type: 'array',
	maxRows: 10,
	fields: [
		{ name: 'question', type: 'text' },
		{ name: 'answer', type: 'textarea' },
	],
}
```

## Criterios de aceptación (Definition of Done)

- [x] `ArrayField` en la unión con `fields` requerido.
- [x] `id` persistido por fila: generación en servidor (create/update/globals/duplicados), preservación en updates y draft/serialize del Admin, deduplicación y exclusión de `id` como campo de fila; tests `test/core/unit/row-ids.unit.spec.ts` y `test/core/integration/row-ids.int.spec.ts`.
- [x] Persistencia JSONB/mongo; casting normaliza filas y `[]` hace round-trip como array.
- [x] Validaciones: required, rango, filas anidadas.
- [x] Editor de filas: añadir/quitar/duplicar/reordenar (`isSortable`), collapsibles (`initCollapsed` para filas existentes e `insertCollapsed` para altas nuevas, default `false`), `labels` singular/plural, `addRowLabel`.
- [x] `admin.rowLabel`: label de fila por nombre de campo o función serializada `(row, index) => string`, con fallback a `labels.singular` + índice. Reactivo en vivo.
- [x] El motor de filas es reutilizado por `blocks`.

## Decisiones de UI

- El `ArrayEditor` pinta su propio header solo cuando hay filas: label del array a la izquierda y `Collapse All` / `Show All` a la derecha (`justify-content: space-between`). "Collapse All" se deshabilita si todas las filas están colapsadas; "Show All" si ninguna lo está.
- El label del array (y el del `group`) se muestra en el header del editor (más grande, ~1.05rem); el label exterior de `FieldWrapper` se oculta para `array`/`group` (evita labels duplicados).
- Titulo de fila: default `labels.singular` + índice (`Imagen 1`). Con `admin.rowLabel` en string se resuelve `row[campo]`; con función, se rehidrata en el cliente (serialización config-time igual que `condition`/`validate`/`filterOptions`). Si el resultado queda vacío/indefinido → fallback al default. El label se recalcula al editar la fila (derived sobre los rows).

## Desviaciones del contrato

- El `id` de fila es un UUID v4 generado por FlexiCMS (mismo criterio que el `id` de documentos), no un ObjectId de Mongo como en Payload. Se persiste dentro de la fila en JSONB/array de Mongo.
