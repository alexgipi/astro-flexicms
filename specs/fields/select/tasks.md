# Tasks Select Field — FlexiCMS

Checklist de ejecución. Ver `plan.md` para el enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-09-19
- **Estado:** ✅ implementado (Oleada A). Pendiente documentado: `isSearchable` (sin UI, select nativo).

## Fase 1 — Tipos y config (requiere common Fase 1)

- [x] `SelectField` en la unión (`src/lib/flexi/types.ts`)
- [x] `options: { label, value }[]` requerido; `hasMany`
- [x] `validateConfig`: `options` requeridas, `defaultValue` ∈ values, sin duplicados (compartido con radio)
- [x] Casting single → string; `hasMany` → `string[]`

## Fase 2 — Validación

- [x] Valores ∈ `options` en server y cliente (single y multi)
- [x] `required` bloquea vacío / array vacío

## Fase 3 — UI

- [x] `SelectField.svelte` single (`<select>` nativo, placeholder, isClearable, readOnly)
- [x] Multi (`hasMany`): `<select multiple>` nativo (no tags UI; reutilizable como cast/BD con `relationship`/`number`)

## Fase 4 — Verificación

- [x] `GET /api/posts` devuelve `status` (string) y `tags` (`string[]`) (verificado: migración de columnas + asserts)
- [x] Guardar un valor fuera de `options` devuelve error (cubierto por asserts)
- [x] `hasMany` persiste y devuelve array