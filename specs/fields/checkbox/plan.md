# Plan Checkbox Field — FlexiCMS

Análisis de la implementación actual frente al contrato (`spec.md`) y enfoque para completar las brechas.

- **Última actualización:** 2026-09-19
- **Estado:** ✅ implementado (Oleada A): renombrado, validación `required` (presencia) en server/cliente, y toggle dentro de `FieldWrapper`.
- **Prerrequisito:** infraestructura común (`specs/fields/common/*`) y renombrado (common Fase 0). ✅

## Estado actual (implementado)

- `checkbox` en `FieldType` (`src/lib/flexi/types.ts`), mapeado a `BOOLEAN` (postgres) / `bool` (mongo).
- `castValue('checkbox', v)` → `Boolean(v)`; `emptyValue` → `false` (`src/lib/casting.ts`).
- En el Admin, `<input type="checkbox">` dentro de `FieldWrapper` en `DocForm`/`GlobalView` (label, description, readOnly/disabled, condition, defaultValue).
- `required` como validación semántica de presencia (el `false` es válido) en server y cliente (`defaultValidateType`).

## Brechas frente al contrato

| # | Brecha | Requisito | Impacto |
| --- | --- | --- | --- |
| G1 | ✅ Tipo `checkbox` (renombrado completado en tipos, casting, DB, admin, config) | R1.1/R1.2 | Resuelto |
| G2 | ✅ Validación `required` de presencia (server + cliente) | R3 | Resuelto |
| G3 | ✅ Toggle en `FieldWrapper` con condition/defaultValue | R4 | Resuelto (sin componente `CheckboxField.svelte` separado) |

## Enfoque de implementación

- **G1**: se resuelve con el renombrado mecánico del common (Fase 0).
- **G2**: validación de presencia en `validate` (server) y en el form (cliente).
- **G3**: cambia el input hardcodeado por un `CheckboxField.svelte` dentro de `FieldWrapper` (common Fase 3).

## Orden sugerido

1. Renombrado (common Fase 0 — cubre G1).
2. Validación `required` (G2).
3. `CheckboxField.svelte` + condition/defaultValue con la UI de campos (common Fase 3–6).

## Riesgos

- No confundir `required` de checkbox con exigir `true`: la doc de Payload valida presencia, `false` es un valor válido.