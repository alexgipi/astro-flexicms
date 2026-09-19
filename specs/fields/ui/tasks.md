# Tasks UI Field — FlexiCMS

Checklist de ejecución. Ver `plan.md` para el enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-09-18
- **Estado:** requiere common (Fases 1 y 3).

## Fase 1 — Tipos y serialización (con common Fase 1)

- [ ] `UIField` en la unión (`src/lib/flexi/types.ts`)
- [ ] No aparece en casting/BD (sin valor)
- [ ] `toClientField`: nodo sin `value`/`name`

## Fase 2 — UI

- [ ] `UIField.svelte`: render del widget con sanitize del HTML
- [ ] `condition` y admin comunes aplicados

## Fase 3 — Verificación

- [ ] `GET /api/posts` no incluye el campo ui ni afecta el payload
- [ ] El widget se renderiza en la vista de edición