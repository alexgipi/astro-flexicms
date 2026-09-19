# Tasks Row Field — FlexiCMS

Checklist de ejecución. Ver `plan.md` para el enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-09-18
- **Estado:** requiere common (Fases 1 y 3).

## Fase 1 — Tipos (con common Fase 1)

- [ ] `RowField` en la unión (`src/lib/flexi/types.ts`)
- [ ] `fields` requerido; sin `name` ni valor
- [ ] `validateConfig`: `fields` no vacío

## Fase 2 — UI

- [ ] `RowField.svelte` (contenedor flex con los campos y sus `width`)

## Fase 3 — Verificación

- [ ] Los campos de la fila se guardan en el padre con sus paths normales
- [ ] Los `width` suman la fila correctamente