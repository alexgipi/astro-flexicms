# Spec Checkbox Field — FlexiCMS

- **Referencia:** `docs/fields/checkbox.md` (Payload)
- **Ámbito:** campo `checkbox`: guarda un booleano y muestra un toggle en el Admin. Las opciones comunes viven en `../common/spec.md`; aquí solo las específicas del tipo y sus ejemplos.
- **Última actualización:** 2026-09-18
- **Prerrequisitos:** `specs/fields/common/spec.md` (tipos, serialización, sanitize, UI de campos, `condition`, `validate`, `defaultValue`).

## Contexto

`checkbox` es un campo booleano: en la API se expone como `true`/`false`, en la BD como `BOOLEAN`/`bool`. Es el tipo *más* simple de validar (solo importa su presencia/existencia). En FlexiCMS hoy existe como tipo nativo `boolean`; se renombra a `checkbox` para parity con Payload.

## Requisitos

### R1 — Tipo

```ts
interface CheckboxField extends FieldBase {
	name: string;
	type: 'checkbox';
}
```

- **R1.1** Almacena un booleano; en la API se expone como `boolean`.
- **R1.2** Equivalencia FlexiCMS: tipo nativo `boolean` → `checkbox`.

### R2 — Opciones específicas

| Opción | Aplica a | Default | Descripción |
| --- | --- | --- | --- |
| `defaultValue` | checkbox | `false` | Booleano (estático) o función `({ user, locale, req }) => boolean`. |
| `required` | checkbox | `false` | Valida que el valor no sea `undefined`/`null` (no exige `true`). |

- No hay más opciones específicas: `admin` hereda las comunes.

### R3 — Validación default

1. `required` → el valor debe estar presente (no `undefined` durante save; `false` es válido).
2. Un `validate` custom recibe el booleano ya casteado.

### R4 — Comportamiento common aplicado

- `condition` → muestra/oculta el toggle.
- `index`/`unique` → índices de BD sobre la columna booleana.
- `defaultValue` → el form arranca con el toggle en ese estado; en `create` se aplica si el campo no viene.
- `hidden`/`access` → se comportan según common (R8/R7).

## Ejemplos

### Básico

```ts
{ name: 'featured', type: 'checkbox', label: 'Destacado', defaultValue: false }
```

### Con required y condition

```ts
{
	name: 'published',
	type: 'checkbox',
	required: true,
	admin: { condition: (data) => data.draft === false, width: '25%' },
}
```

## Criterios de aceptación (Definition of Done)

- [x] `CheckboxField` en la unión y renombrado `boolean → checkbox` aplicado (common Fase 0).
- [x] Validación `required` (presencia, no valor `true`).
- [x] Toggle renderizado en la vista de edición con label, description y readOnly.
- [x] `defaultValue` aplica en create y en el form.

## Desviaciones del contrato

- Ninguna estructural; solo renombrado mecánico `boolean → checkbox`. El toggle es el `<input type="checkbox">` nativo del Admin (sin estilizar como switch; UI dedicada pendiente, 2026-09-19).