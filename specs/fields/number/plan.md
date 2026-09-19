# Plan Number Field — FlexiCMS

Análisis de la implementación actual frente al contrato (`spec.md`) y enfoque para completar las brechas.

- **Última actualización:** 2026-09-19
- **Estado:** ✅ `min`/`max` implementado (Oleada A). `hasMany` pendiente (UI, validación per-ítem, `validateConfig min<=max`).
- **Prerrequisito:** infraestructura común (`specs/fields/common/*`). ✅

## Estado actual (implementado)

- `number` en `FieldType` (`src/lib/flexi/types.ts`), mapeado a `DOUBLE PRECISION` (postgres) / `double` (mongo).
- `castValue('number', v)` → `Number(v)`; `emptyValue` → `null` (`src/lib/casting.ts`).
- `min`/`max`/`step`/`placeholder`/`readOnly` tipados y aplicados en el input (`FieldWrapper` en `DocForm`/`GlobalView`).
- Validación default `number`: required + min/max, en server y cliente (`defaultValidateType`).
- `hasMany`: casting compartido en `castField` y persistencia array (`JSONB`/array de double), sin UI aún.

## Brechas frente al contrato

| # | Brecha | Requisito | Impacto |
| --- | --- | --- | --- |
| G1 | ✅ `min`/`max` en el tipo; `hasMany` activo vía `FieldBase` (cast/BD OK) | R2 | Tipado + validación |
| G2 | ✅ Validación de rango (server + cliente, `defaultValidateType`) | R3 | Resuelto |
| G3 | ✅ Input numérico en el Admin (min/max/step/placeholder) | R2/R4 | Resuelto (sin componente `NumberField.svelte`) |
| G4 | ❌ `validateConfig`: `min <= max` | R2 | Pendiente |
| G5 | ❌ `hasMany`: validación per-ítem + editor de array | R2/R4 | Pendiente (fase hasMany transversal) |

## Enfoque de implementación

- **G1**: extender `NumberField` con `min`/`max`/`hasMany`; casting multi-valor igual que `select.hasMany`/`relationship.hasMany`.
- **G2**: `number(value, args)` reutilizable server/cliente.
- **G3**: `NumberField.svelte` con `min`/`max`/`step`; `hasMany` con input de tags/array (compartido con `select.hasMany`).

## Orden sugerido

1. Tipos (`min`/`max`/`hasMany`) con common Fase 1.
2. Validación default `number(value, args)`.
3. `NumberField.svelte`; soporte `hasMany` en form y casting.

## Riesgos

- `NaN`/`Infinity` al castear: el cast debe producir `null` (no `NaN`) para no propagar valores inválidos a la BD.
- `hasMany` en BD debe definir si es array (mongo) o `JSONB` (postgres), igual que `relationship`.