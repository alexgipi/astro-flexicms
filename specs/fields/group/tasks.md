# Tasks Group Field — FlexiCMS

Checklist de ejecución. Ver `plan.md` para el enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-09-19
- **Estado:** completado (types/config, persistencia, paths/validación, UI, verificación). Implementado como `GroupFieldType`, `GroupEditor.svelte` (siempre abierto, sin collapsible; `admin.collapse` eliminado) con `FieldRenderer` recursivo, JSONB/objeto, error de validación con path completo `address.city`.

## Fase 1 — Tipos y config (con common Fase 1)

- [x] `GroupField` en la unión (`src/lib/flexi/types.ts`)
- [x] `fields` requerido
- [x] Persistencia anidada: JSONB (postgres) / objeto (mongo)

## Fase 2 — Paths y validación

- [x] Paths compuestos (`address.city`) en casting y validate
- [x] Validación anidada de los campos del grupo
- [x] Errores con path completo (`address.city: requerido`)

## Fase 3 — UI (requiere common Fase 3 y el renderizador recursivo)

- [x] Render de los campos del grupo (siempre abierto, sin collapsible; label único del `GroupEditor`)
- [x] `condition`, `defaultValue` con data por path de grupo

## Fase 4 — Verificación

- [x] `GET /api/posts` devuelve `address` como objeto
- [x] Guardar con `address.city` requerido vacío devuelve error con path
- [x] Render anidado correcto con collapsible