# Tasks Row Field — FlexiCMS

Checklist de ejecución. Ver `plan.md` para el enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-09-23
- **Estado:** implementado y verificado (con common Fases 1 y 3).

## Fase 1 — Tipos (con common Fase 1)

- [x] `RowField` en la unión (`src/lib/flexi/types.ts`)
- [x] `fields` requerido; sin `name` ni valor
- [x] `validateConfig`: `fields` no vacío

## Fase 2 — UI

- [x] `RowField.svelte` (contenedor flex con los campos y sus `width`)

## Fase 3 — Verificación

- [x] Los campos de la fila se guardan en el padre con sus paths normales
- [ ] UI/`width` suman la fila correctamente