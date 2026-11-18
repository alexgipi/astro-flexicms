# Tasks Group Field — FlexiCMS

Checklist de ejecución. Ver `plan.md` para el enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-11-17
- **Estado:** implementado y verificado (groups estructurales y presentacionales, persistencia, paths/validación, UI, access y hooks).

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

## Fase 5 — Group presentacional (sin `name`)

- [x] Tipo y config permiten omitir `name`; label es opcional y `fields` sigue requerido.
- [x] Esquema/casting/validación aplanan fields al padre; dentro de un group estructural, quedan como hermanos de sus otros fields.
- [x] Draft, serialización, errores, hooks y field access conservan el contenedor/path correctos sin crear una clave vacía o `undefined`.
- [x] `GroupEditor` se reutiliza para ambos modos y `FieldRenderer` conserva wrapper y clases.
- [x] Tests de config, casting, round-trip, validación, access y hooks en `test/fields/oleada-group-check.int.spec.ts` y `test/core/unit/field-hooks.unit.spec.ts`.
