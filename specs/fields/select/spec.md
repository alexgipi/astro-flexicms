# Spec Select Field — FlexiCMS

- **Referencia:** `docs/fields/select.md` (Payload)
- **Ámbito:** campo `select`: dropdown de opciones, con soporte multi-selección (`hasMany`). Las opciones comunes viven en `../common/spec.md`; aquí solo las específicas del tipo y sus ejemplos.
- **Última actualización:** 2026-09-18
- **Prerrequisitos:** `specs/fields/common/spec.md`.

## Contexto

`select` guarda un string o un array de strings y muestra un dropdown/single-select en el Admin. Es el hermano "cerrado" de `radio` (una sola opción) y de `relationship.hasMany` (multi-valor de strings). Comparte con `radio` la tabla de `options`.

## Requisitos

### R1 — Tipo

```ts
interface SelectField extends FieldBase {
	name: string;
	type: 'select';
}
```

- **R1.1** Almacena un string; con `hasMany`, un `string[]`. En la API se expone igual.

### R2 — Opciones específicas

| Opción | Aplica a | Default | Descripción |
| --- | --- | --- | --- |
| `options` \* | select | — | `{ label: string; value: string }[]`. Requerido. |
| `hasMany` | select | `false` | Multi-selección: valor como array. |
| `defaultValue` | select | — | String (o `string[]` con `hasMany`); debe estar entre los `values`. |
| `admin.isClearable` | select | — | Permite limpiar la selección. |
| `admin.isSearchable` | select | — | Dropdown con búsqueda. |
| `admin.placeholder` | select | — | Placeholder del dropdown. |

_\* Obligatorio._

### R3 — Validación default

1. `required` → el valor no puede estar vacío (ni array vacío si `hasMany`).
2. Cada valor debe estar entre los `values` de `options`.
3. `defaultValue` ∈ `options` (regla de `validateConfig`).

### R4 — Comportamiento common aplicado

- `defaultValue` → prefill al crear (single o multi).
- `condition` → muestra/oculta el dropdown.
- `index`/`unique` → índices sobre el string (o columna de array en `hasMany`).
- `hasMany` → misma estrategia de persistencia que `relationship.hasMany` (postgres `JSONB` / mongo array).

## Ejemplos

### Simple

```ts
{
	name: 'status',
	type: 'select',
	options: [
		{ label: 'Borrador', value: 'draft' },
		{ label: 'Publicado', value: 'published' },
	],
	defaultValue: 'draft',
	admin: { isClearable: true },
}
```

### HasMany

```ts
{
	name: 'tags',
	type: 'select',
	hasMany: true,
	options: [
		{ label: 'Guía', value: 'guide' },
		{ label: 'Tutorial', value: 'tutorial' },
	],
	admin: { isSearchable: true },
}
```

## Criterios de aceptación (Definition of Done)

- [x] `SelectField` en la unión con `options` requeridas y `hasMany`.
- [x] Validación de valores ∈ `options` (server + cliente) y de config (`defaultValue` ∈ `options`).
- [x] Dropdown single y multi (`hasMany`) en la vista de edición.
- [x] `admin.isClearable` → opción placeholder en el select nativo.

## Desviaciones del contrato

- FlexiCMS no implementa un select react con virtualización: usa `<select>` nativo. **`admin.isSearchable` queda documentado pero sin UI** (requiere select con búsqueda, pendiente de la oleada de componentes react del Admin). Verificado 2026-09-19.