# Plan Email Field — FlexiCMS

Análisis de la implementación actual frente al contrato (`spec.md`) y enfoque para completar las brechas.

- **Última actualización:** 2026-09-19
- **Estado:** ✅ implementado (Oleada A). `users.email` usa ya `type: 'email'`.
- **Prerrequisito:** infraestructura común (`specs/fields/common/*`). ✅

## Estado actual (implementado)

- `EmailField` en la unión; casting/BD = `text` (`TEXT`/`string`).
- Helper `email(value)` con regex compartido server/cliente (`src/lib/validation.ts`).
- Validación default: required + formato, en server y en el form (`defaultValidateType`).
- UI: input `type=email` reutilizando `TextField` (`inputType: "email"`) con placeholder/autoComplete/readOnly.
- `unique` → índice (preexistente en `users.email`).

## Brechas frente al contrato

| # | Brecha | Requisito | Impacto |
| --- | --- | --- | --- |
| G1 | ✅ `EmailField` en la unión | R1 | Resuelto |
| G2 | ✅ Validación de formato (`email(value)`) | R3 | Server + cliente |
| G3 | ✅ Input dedicado en el Admin (`inputType: "email"`) | R2/R4 | Resuelto |

## Enfoque de implementación

- Es un `text` con validación + `input[type=email]`. Se implementa encima de la infraestructura común tan pronto como exista `TextField` (Fases 1–5 de common).
- La validación de formato vive en un helper `email(value)` compartido server/cliente.

## Orden sugerido

1. Tipos y casting (con common Fase 1).
2. Helper `email()` + validación default.
3. `EmailField.svelte` (reutiliza `TextField` con `type=email`).

## Riesgos

- No duplicar lógica de validación server/cliente: reutilizar el helper.
- Decidir una regex de correo estable (evitar falsos negativos con dominios nuevos).