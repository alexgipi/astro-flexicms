# Plan Select Field — FlexiCMS

Análisis de la implementación actual frente al contrato (`spec.md`) y enfoque para completar las brechas.

- **Última actualización:** 2026-09-19
- **Estado:** ✅ implementado (Oleada A). Pendiente documentado: `isSearchable` (sin UI, select nativo).
- **Prerrequisito:** infraestructura común (`specs/fields/common/*`). ✅

## Estado actual (implementado)

- `SelectField` en la unión; `options: { label, value }[]` requerido con `hasMany`.
- `validateConfig` comparte la regla de `options` con `radio`.
- Casting single → string; `hasMany` → `string[]` (rama compartida en `castField` con `relationship`/`number`).
- Persistencia single = `text`; `hasMany` = `JSONB` (postgres) / array de strings (mongo).
- Validación ∈ options (single y multi) y `required` en server/cliente.
- `SelectField.svelte`: `<select>` nativo single (placeholder, isClearable, readOnly) y `<select multiple>` para `hasMany`.

## Brechas frente al contrato

| # | Brecha | Requisito | Impacto |
| --- | --- | --- | --- |
| G1 | ✅ `SelectField` en la unión | R1 | Resuelto |
| G2 | ✅ Regla de config (`options`, `defaultValue` ∈ options) | R2 | Resuelto |
| G3 | ✅ Validación de valores en server/cliente (single y multi) | R3 | Resuelto |
| G4 | ✅ `SelectField.svelte` single + multi (`<select multiple>`) | R2/R4 | Resuelto |
| G5 | ✅ `hasMany` con estrategia de persistencia definida | R4 | Resuelto |
| G6 | ❌ `isSearchable` sin UI (select nativo no la incluye) | R2 | Documentado |

## Enfoque de implementación

- Persistencia single = `text`; `hasMany` = misma estrategia que `relationship.hasMany`.
- `validateConfig` comparte la regla de `options` con `radio`.
- UI: `<select>` nativo single y listbox simple multi (compartido con `relationship.hasMany` y `number.hasMany` para arrays).

## Orden sugerido

1. Tipos + regla de config (con common Fase 1).
2. Validación server/cliente.
3. `SelectField.svelte` single; luego multi con el input de tags común.

## Riesgos

- Mantener en un solo sitio la serialización de arrays multi-valor (`select`/`relationship`/`number` `hasMany`).