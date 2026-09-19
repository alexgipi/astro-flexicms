# Spec Number Field — FlexiCMS

- **Referencia:** `docs/fields/number.md` (Payload)
- **Ámbito:** campo `number`: guarda un número (entero o decimal). Las opciones comunes viven en `../common/spec.md`; aquí solo las específicas del tipo y sus ejemplos.
- **Última actualización:** 2026-09-18
- **Prerrequisitos:** `specs/fields/common/spec.md`.

## Contexto

`number` almacena un valor numérico con validación de rango (`min`/`max`). En FlexiCMS ya existe como tipo nativo `number` (BD `DOUBLE PRECISION`/`double`), pero sin `min`/`max`/`admin.step` ni UI dedicada. Soporta `hasMany` (array de números).

## Requisitos

### R1 — Tipo

```ts
interface NumberField extends FieldBase {
	name: string;
	type: 'number';
}
```

- **R1.1** Almacena un número; en la API se expone como `number` (o `number[]` con `hasMany`).
- **R1.2** En FlexiCMS, `number` es el mismo tipo para enteros y decimales (misma columna `DOUBLE PRECISION`).

### R2 — Opciones específicas

| Opción | Aplica a | Default | Descripción |
| --- | --- | --- | --- |
| `min` | number | — | Valor mínimo (validación default). |
| `max` | number | — | Valor máximo (validación default). |
| `hasMany` | number | `false` | Almacena un array de números. |
| `admin.placeholder` | number | — | Placeholder del input. |
| `admin.step` | number | — | Incremento para `<input type="number">`. |
| `admin.autoComplete` | number | — | Autocompletado del navegador. |

### R3 — Validación default

1. `required` → el valor no puede ser `undefined`/`null`.
2. `min` → `value >= min`.
3. `max` → `value <= max`.
4. Con `hasMany`: cada ítem cumple `min`/`max`.

### R4 — Comportamiento common aplicado

- `defaultValue` (estático o función) → number; vacío → `null` o `0` según payload (decisión: `null` si no required, `0` si required).
- `condition` → muestra/oculta el input.
- `index`/`unique`/`required` → columnas/índices de BD.
- `hasMany` → casting a array, igual que `select`/`relationship` multi-valor.

## Ejemplos

### Básico

```ts
{ name: 'views', type: 'number' }
```

### Con rango y step

```ts
{
	name: 'priority',
	type: 'number',
	min: 1,
	max: 10,
	admin: { step: 1, placeholder: '1-10' },
}
```

### HasMany

```ts
{ name: 'years', type: 'number', hasMany: true }
```

## Criterios de aceptación (Definition of Done)

- [x] `NumberField` en la unión con `min`/`max`/`hasMany`.
- [x] Validación default (required + min/max) en server y cliente.
- [x] Input `type="number"` con `min`/`max`/`step`/placeholder en la vista de edición.
- [ ] `hasMany` cast y persistencia como array. **Pendiente**: dejado fuera de la Oleada A (2026-09-19) — el casting/adaptador multi se implementó compartido con `select`/`relationship`, pero la UI y el DoD completo quedan para la oleada transversal de `hasMany`.

## Desviaciones del contrato

- `number` es el único tipo numérico (Payload no distingue int/float en la API). No hay `BigInt` de momento.
- El `emptyValue` de un number no requerido se decide en `casting.ts` (`null`), igual que en Payload.