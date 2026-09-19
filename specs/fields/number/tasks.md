# Tasks Number Field — FlexiCMS

Checklist de ejecución. Ver `plan.md` para el enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-09-19
- **Estado:** ✅ min/max implementado (Oleada A); `hasMany` pendiente (UI y validación per-ítem).

## Fase 1 — Tipos (requiere common Fase 1)

- [x] `min`/`max` en `NumberField` (`src/lib/flexi/types.ts`); `hasMany` disponible vía `FieldBase` (transversal)
- [x] Casting `hasMany` → array de números (postgres `JSONB`, mongo array de double) — rama compartida en `castField`
- [ ] `validateConfig`: `min <= max`

## Fase 2 — Validación

- [x] `defaultValidateType` para `number`: required + min/max (server)
- [x] Ídem en cliente (onChange/submit)
- [ ] `hasMany`: cada ítem valida min/max (depende de la fase hasMany transversal)

## Fase 3 — UI

- [x] Input `type=number` con min/max/step, placeholder y readOnly (dentro de `FieldWrapper` en `DocForm`/`GlobalView`; sin componente `NumberField.svelte`)
- [ ] `hasMany`: edición de array (tags) reutilizable

## Fase 4 — Verificación

- [x] `GET /api/posts` devuelve `rating`/números como number (verificado en dev server)
- [x] Guardar valor fuera de `min`/`max` devuelve error (cubierto por asserts)
- [ ] `hasMany` persiste y devuelve `number[]` (pendiente de la fase hasMany)