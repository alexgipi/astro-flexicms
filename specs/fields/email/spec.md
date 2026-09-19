# Spec Email Field — FlexiCMS

- **Referencia:** `docs/fields/email.md` (Payload)
- **Ámbito:** campo `email`: string validado como dirección de correo. Las opciones comunes viven en `../common/spec.md`; aquí solo las específicas del tipo y sus ejemplos.
- **Última actualización:** 2026-09-18
- **Prerrequisitos:** `specs/fields/common/spec.md`.

## Contexto

`email` es un `text` con validación de formato. En la BD se almacena igual que `text` (`TEXT`/`string`), pero la validación default comprueba que el valor sea una dirección de correo válida antes de persistir. Es el campo típico para `auth` (cuenta de usuario) — la integración con auth queda documentada, no implementada.

## Requisitos

### R1 — Tipo

```ts
interface EmailField extends FieldBase {
	name: string;
	type: 'email';
}
```

- **R1.1** Almacena un string en la BD; en la API se expone como `string`.

### R2 — Opciones específicas

| Opción | Aplica a | Default | Descripción |
| --- | --- | --- | --- |
| `admin.placeholder` | email | — | Placeholder del input. |
| `admin.autoComplete` | email | — | Autocompletado del navegador (`email`, `username`, etc.). |

- No hay más opciones específicas: `minLength`/`maxLength` son heredables de `text` (el contrato Payload no las lista para email, se documentan como pendiente de decisión si hace falta).

### R3 — Validación default

1. `required` → el valor no puede ser vacío.
2. Formato: regex de email (`/^\S+@\S+\.\S+$/` o equivalente razonable; ver nota de desviación).
3. `validate` custom reemplaza la default de formato (puede delegar en `email(value)`).

### R4 — Comportamiento common aplicado

- `unique` → índice único (útil para cuentas de usuario).
- `index` → índice para queries.
- `defaultValue`, `condition`, `hidden`, `access` → según common.
- `required` en el campo auth de usuario → bloquea la creación si no viene.

## Ejemplos

### Básico

```ts
{ name: 'contactEmail', type: 'email', required: true }
```

### Con unique y placeholder

```ts
{
	name: 'email',
	type: 'email',
	required: true,
	unique: true,
	admin: { placeholder: 'tu@correo.com' },
}
```

## Criterios de aceptación (Definition of Done)

- [x] `EmailField` en la unión; casting y BD = `text` (`TEXT`/`string`).
- [x] Validación de formato en server y cliente.
- [x] Input `type="email"` con placeholder/readOnly en la vista de edición.

## Desviaciones del contrato

- La regex de email es una decisión FlexiCMS: se usa `/^\S+@\S+\.\S+$/` (sin depender de `validator`), expuesta como helper `email(value)` en `src/lib/validation.ts`. El contrato Payload solo exige "formato de email válido".
- La validación custom `email(value)` (delegable) se expone como helper reutilizable.
- El campo auth de usuario (`users.email`) pasa a `type: 'email'` como banco de pruebas (Oleada A, 2026-09-19); `validateConfig` admite `email` como tipo del campo de auth.