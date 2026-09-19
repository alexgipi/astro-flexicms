# Spec Text Field — FlexiCMS

- **Referencia:** `docs/fields/text.md` y `docs/fields/textarea.md` (Payload)
- **Ámbito:** campo `text` (y su variante `textarea`): guarda un string y muestra un input de una línea en el Admin. Las opciones comunes viven en `../common/spec.md`; aquí solo las específicas del tipo y sus ejemplos.
- **Última actualización:** 2026-09-18
- **Prerrequisitos:** `specs/fields/common/spec.md` (tipos, serialización, sanitize, UI de campos, `condition`, `validate`, `defaultValue`).

## Contexto

`text` es el campo más simple y el primero en implementarse: sirve como banco de pruebas de la infraestructura común (tipos, sanitize, `clientField`, `FieldWrapper`, `condition`, `validate`).

`textarea` es la misma variante multilínea (misma validación, input `<textarea>` con `admin.rows`).

> **Verificación 2026-09-18:** el spec cumple `docs/fields/text.md` y `docs/fields/textarea.md`. `hasMany` en `text` queda pendiente (common R8); `rtl` fuera de scope. La sección "Slug Field" de `text.md` se traspasa a la spec propia `../slug/`.

## Requisitos

### R1 — Tipo

```ts
interface TextField extends FieldBase {
	name: string;
	type: 'text';
}
```

- **R1.1** Almacena un string en la BD; en la API se expone como `string`.
- **R1.2** `textarea` extiende `TextField` y cambia `type: 'textarea'`.

### R2 — Opciones específicas

| Opción | Aplica a | Default | Descripción |
| --- | --- | --- | --- |
| `minLength` | text, textarea | — | Longitud mínima (validación default). |
| `maxLength` | text, textarea | — | Longitud máxima (validación default). |
| `admin.placeholder` | text, textarea | — | Placeholder del input. |
| `admin.autoComplete` | text | — | Autocompletado del navegador. |
| `admin.rows` | textarea | `2` | Filas visibles del textarea. |

### R3 — Validación default

Si no hay `validate` custom, la validación comprueba, en orden:

1. `required` → el valor no puede ser vacío.
2. `minLength` → `value.length >= minLength`.
3. `maxLength` → `value.length <= maxLength`.

`required` + `minLength`/`maxLength` aplican igual a `textarea`.

### R4 — Comportamiento common aplicado

- `defaultValue` (estático o función) → string; vacío → `''`.
- `condition` → muestra/oculta el input en el Admin.
- `validate` custom puede delegar en la default: `text(value, args)`.
- `index`/`unique`/`required` → columnas/índices de BD (ver common).

## Ejemplos

### Campo básico

```ts
{ name: 'title', type: 'text', label: 'Title', required: true }
```

### Con límites y placeholder

```ts
{
	name: 'subtitle',
	type: 'text',
	required: true,
	minLength: 3,
	maxLength: 120,
	admin: { placeholder: 'Un breve subtitulo', width: '50%' },
}
```

### Con condition (serializada)

```ts
{
	name: 'subtitle',
	type: 'text',
	admin: {
		condition: (data) => data.showSubtitle === true,
	},
}
```

### Con defaultValue función y validate custom

```ts
{
	name: 'attribution',
	type: 'text',
	defaultValue: () => new Date().getFullYear().toString(),
	validate: (value) => /^[a-z]+$/i.test(String(value ?? '')) || 'Solo letras',
}
```

### Textarea

```ts
{ name: 'body', type: 'textarea', label: 'Body', admin: { rows: 8 } }
```

## Criterios de aceptación (Definition of Done)

- [x] `TextField`/`TextareaField` definidos en la unión (R1) + `TextAdminOptions`/`TextareaAdminOptions`.
- [x] `minLength`/`maxLength`/`placeholder`/`rows` tipados y aplicados (server + cliente).
- [x] Validación default (required + min/max) en server y cliente.
- [x] El campo se renderiza en la vista de edición con label, placeholder, readOnly y condition (`FieldWrapper` + `TextField`).
- [x] `defaultValue` aplica en create y en el form.
- [x] `textarea` funcional como variante `rows`.

## Desviaciones del contrato

- `text` no soporta `hasMany` por ahora (ver common R8).
- `admin.autoComplete` es opcional; `rtl` queda fuera de scope salvo necesidad real.