# Plan Date Field — FlexiCMS

Análisis de la implementación actual frente al contrato (`spec.md`) y enfoque para completar las brechas.

- **Última actualización:** 2026-09-27
- **Estado:** ✅ renombrado, casting a timestamp, serialización ISO 8601 y validación de formato implementados (Oleada A). Pendiente: `admin.date` (`pickerAppearance`/`displayFormat`/`min`/`max`) y el picker configurable.
- **Prerrequisito:** infraestructura común (`specs/fields/common/*`) y renombrado (common Fase 0). ✅

## Estado actual (implementado)

- `date` en `FieldType` (`src/lib/flexi/types.ts`), mapeado a `TIMESTAMPTZ` (postgres) / `date` (mongo).
- `castValue('date', v)` → `Date` (o `null` si la fecha no parsea) en `src/lib/casting.ts`; la respuesta REST lo serializa como ISO 8601.
- En el Admin, `<input type="datetime-local">` inline en `DocForm`/`GlobalView` (degradado); el form serializa con `toISOString()` (`src/lib/admin/field-form.ts`).
- Validación de formato (ISO 8601/timestamp) en server y cliente (`defaultValidateType`).
- `createdAt`/`updatedAt` ya usan este tipo de columna.

## Brechas frente al contrato

| # | Brecha | Requisito | Impacto |
| --- | --- | --- | --- |
| G1 | ✅ Renombrado `datetime` → `date` (common Fase 0) | R1.1/R1.2 | Resuelto |
| G2 | ❌ Sin `admin.date.*` (pickerAppearance/displayFormat/min/max) | R2 | UX del editor |
| G3 | ✅ Validación de formato en server/cliente | R3 | Resuelto |
| G4 | ✅ Serialización ISO 8601 en la API | R1.1 | Resuelto |

## Enfoque de implementación

- **G1**: renombrado mecánico del common (Fase 0); el mapping BD/casting no cambia. ✔
- **G2**: `admin.date` tipado y `DateField.svelte` con picker configurable (common Fase 3) — pendiente.
- **G3**: helper de validación de fecha compartido server/cliente. ✔
- **G4**: cerrada; la API devuelve ISO 8601 porque el casting produce `Date` y el Admin serializa con `toISOString()`.

## Orden sugerido

1. Renombrado (common Fase 0 — cubre G1). ✔
2. Tipado de `admin.date` + validación de formato (G3). ✔
3. `DateField.svelte` + picker (G2). ⚠️ pendiente

## Riesgos

- Zonas horarias: el timestamp debe persistir/normalizarse en UTC para no variar entre entornos.
- `datetime-local` del navegador y los rangos `min`/`max` deben traducir entre string local e ISO.