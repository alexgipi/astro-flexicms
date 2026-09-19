# Spec Date Field — FlexiCMS

- **Referencia:** `docs/fields/date.md` (Payload)
- **Ámbito:** campo `date`: guarda un timestamp (fecha y/o hora). Las opciones comunes viven en `../common/spec.md`; aquí solo las específicas del tipo y sus ejemplos.
- **Última actualización:** 2026-09-18
- **Prerrequisitos:** `specs/fields/common/spec.md`.

## Contexto

`date` representa un instante de tiempo. En FlexiCMS hoy existe como tipo nativo `datetime`; se renombra a `date` (parity con Payload). En la API se expone como string ISO 8601; en BD como `TIMESTAMPTZ` (postgres) / `date` (mongo). El Admin usa un selector de fecha/hora configurable (`admin.date.pickerAppearance`).

## Requisitos

### R1 — Tipo

```ts
interface DateField extends FieldBase {
	name: string;
	type: 'date';
}
```

- **R1.1** Almacena un timestamp; en la API se expone como `string` ISO 8601.
- **R1.2** Equivalencia FlexiCMS: tipo nativo `datetime` → `date`. No hay `datetime` separado.

### R2 — Opciones específicas

| Opción | Aplica a | Default | Descripción |
| --- | --- | --- | --- |
| `defaultValue` | date | — | `Date` \| string ISO \| timestamp \| función que devuelve cualquiera de los anteriores. |
| `admin.date.pickerAppearance` | date | `default` | `default` \| `dayOnly` \| `monthOnly` \| `timeOnly` \| `yearOnly`. |
| `admin.date.displayFormat` | date | — | Formato de visualización (ej. `dd-MM-yyyy`). |
| `admin.date.min` / `admin.date.max` | date | — | Rango permitido en el picker. |
| `admin.placeholder` | date | — | Placeholder del input. |

### R3 — Validación default

1. `required` → el valor no puede ser vacío.
2. Formato: el valor debe poder parsearse como fecha válida (ISO 8601 o timestamp).
3. `validate` custom recibe el valor; puede delegar en la validación de formato.

### R4 — Comportamiento common aplicado

- `defaultValue` (estático o función) → se castea a timestamp en `create`.
- `condition`, `hidden`, `access` → según common.
- `index`/`unique` → índices de BD sobre la columna temporal.
- `createdAt`/`updatedAt` (default-fields) usan la misma persistencia temporal.

## Ejemplos

### Básico

```ts
{ name: 'publishDate', type: 'date' }
```

### Con picker de solo fecha y default

```ts
{
	name: 'eventDate',
	type: 'date',
	defaultValue: () => new Date(),
	admin: {
		date: { pickerAppearance: 'dayOnly', displayFormat: 'dd-MM-yyyy' },
	},
}
```

## Criterios de aceptación (Definition of Done)

- [x] `DateField` en la unión; renombrado `datetime → date` aplicado (common Fase 0).
- [x] Casting a timestamp y serialización ISO 8601 en la API.
- [x] Validación de formato en server y cliente.
- [ ] Picker de fecha/hora configurable en la vista de edición. **Parcial**: input `datetime-local` con `required`; `admin.date.pickerAppearance`/`displayFormat`/`min`/`max` documentados pero sin UI dedicada (2026-09-19).

## Desviaciones del contrato

- FlexiCMS no distingue `date`/`datetime` (Payload los unifica en ISO timestamps; ver common "Fechas").
- Los valores se serializan siempre como ISO 8601 (UTC) para parity con el resto de la API.