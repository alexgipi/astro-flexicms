# Plan Radio Field — FlexiCMS

Análisis de la implementación actual frente al contrato (`spec.md`) y enfoque para completar las brechas.

- **Última actualización:** 2026-09-19
- **Estado:** ✅ implementado (Oleada A).
- **Prerrequisito:** infraestructura común (`specs/fields/common/*`). ✅

## Estado actual (implementado)

- `RadioField` en la unión; `options: { label, value }[]` requerido con `admin.layout` (horizontal/vertical).
- `validateConfig`: options requeridas, sin `value`s duplicados y `defaultValue` ∈ values.
- Casting/persistencia idénticos a `text` (`TEXT`/`string`).
- Validación de valor ∈ `options` y `required` en server/cliente (`defaultValidateType`).
- `RadioField.svelte` (grupo de radio buttons nativo dentro de `FieldWrapper`).

## Brechas frente al contrato

| # | Brecha | Requisito | Impacto |
| --- | --- | --- | --- |
| G1 | ✅ `RadioField` en la unión | R1 | Resuelto |
| G2 | ✅ Regla de config (`options` requeridas, `defaultValue` ∈ options, sin duplicados) | R2 | Resuelto |
| G3 | ✅ Validación de valor ∈ options en server/cliente | R3 | Resuelto |
| G4 | ✅ `RadioField.svelte` con `admin.layout` | R2/R4 | Resuelto |

## Enfoque de implementación

- Casting/persistencia idénticos a `text` (`TEXT`/`string`).
- `validateConfig` gana la regla `options` requeridas + `defaultValue` ∈ values.
- UI: grupo de radio buttons nativos dentro del `FieldWrapper`.

## Orden sugerido

1. Tipos + regla de config (con common Fase 1).
2. Validación server/cliente.
3. `RadioField.svelte`.

## Riesgos

- `options` con `value`s duplicados: `validateConfig` debe rechazarlos (ambigüedad).