# Tasks Email Field — FlexiCMS

Checklist de ejecución. Ver `plan.md` para el enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-09-19
- **Estado:** ✅ implementado (Oleada A).

## Fase 1 — Tipos (requiere common Fase 1)

- [x] `EmailField` en la unión (`src/lib/flexi/types.ts`)
- [x] Casting/BD reutiliza `text` (`TEXT`/`string`)

## Fase 2 — Validación

- [x] Helper `email(value)` (regex) compartido server/cliente — exportado en `src/lib/validation.ts`
- [x] Validación default: required + formato, en server
- [x] Ídem en cliente (onChange/submit)

## Fase 3 — UI

- [x] Input `type=email` reutilizando `TextField` (`inputType: "email"`) con placeholder, autoComplete y readOnly — sin componente `EmailField.svelte` dedicado

## Fase 4 — Verificación

- [x] El email se expone como string (cubierto por asserts; el campo real está en `users.email`, no en posts)
- [x] Guardar un email inválido devuelve error de validación (cubierto por asserts)
- [x] `unique` crea índice en BD (índice unique preexistente en `users.email`)