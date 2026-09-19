# Tasks Radio Field — FlexiCMS

Checklist de ejecución. Ver `plan.md` para el enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-09-19
- **Estado:** ✅ implementado (Oleada A).

## Fase 1 — Tipos y config (requiere common Fase 1)

- [x] `RadioField` en la unión (`src/lib/flexi/types.ts`)
- [x] `options: { label, value }[]` requerido; `admin.layout`
- [x] `validateConfig`: `options` requeridas, `defaultValue` ∈ values, sin `value`s duplicados
- [x] Casting/BD reutiliza `text` (`TEXT`/`string`)

## Fase 2 — Validación

- [x] Valor ∈ `options` en server y cliente
- [x] `required` bloquea vacío

## Fase 3 — UI

- [x] `RadioField.svelte` (radio buttons, `admin.layout` horizontal/vertical, readOnly)

## Fase 4 — Verificación

- [x] El `value` elegido se expone como string (cubierto por asserts + migración de columnas en dev)
- [x] Guardar un valor fuera de `options` devuelve error (cubierto por asserts)
- [x] Config con `options` vacías falla en arranque (regla de `validateConfig` + assert añadido)