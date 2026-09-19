# Tasks Date Field — FlexiCMS

Checklist de ejecución. Ver `plan.md` para el enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-09-19
- **Estado:** ✅ renombrado y validación de formato implementados (Oleada A); `admin.date` y picker configurable pendientes.

## Fase 1 — Renombrado (con common Fase 0)

- [x] `datetime → date` en `types.ts`, `casting.ts`, `postgres.ts`, `mongo.ts`, `Dashboard.svelte`, `flexicms.config.ts`
- [x] `DateField` en la unión (common Fase 1)

## Fase 2 — Tipos y validación

- [ ] `admin.date` tipado (`pickerAppearance`, `displayFormat`, `min`, `max`)
- [x] Validación de formato de fecha (ISO/timestamp) en server y cliente
- [ ] Rango `min`/`max` del picker

## Fase 3 — UI

- [ ] `DateField.svelte` con picker según `pickerAppearance` — hoy `input type=datetime-local` inline (degradado); componente y picker configurable pendientes
- [x] `defaultValue` (Date/string/timestamp/función) casteado en create (server) — nota: el prefill del form para `date` queda pendiente

## Fase 4 — Verificación

- [ ] `GET /api/posts` devuelve la fecha como ISO 8601 — hoy sale el formato bruto de la BD (normalización ISO pendiente)
- [x] Guardar fecha inválida devuelve error (cubierto por asserts)
- [x] `createdAt`/`updatedAt` siguen funcionando tras el renombrado