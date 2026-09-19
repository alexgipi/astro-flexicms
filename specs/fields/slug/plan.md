# Plan Slug Field — FlexiCMS

Análisis de la implementación actual frente al contrato (`spec.md`) y enfoque para completar las brechas. El tipo ya está implementado.

- **Última actualización:** 2026-09-18
- **Estado:** ✅ implementado (server-side). Pendiente: integración con la unión `Field`, validaciones finas y UI.

## Estado actual (implementado)

- `slug` en `FieldType` (`src/lib/flexi/types.ts`), mapeado a `TEXT`/`string`.
- `src/lib/slug.ts`: `generateFieldName`, `injectSlugFields` (inyecta el flag `{name}_generateSlug`), `applySlugAutogenerate` (POST/PATCH), reutilizando `defaultSlugify` (`src/lib/slugify.ts`).
- `slugify` configurable (default `({ valueToSlugify }) => defaultSlugify(...)`), con `data` en args.
- Choque `unique` → error legible vía `src/lib/db/errors.ts`.
- El flag usa `type: 'checkbox'` (renombrado completado en common Fase 0; antes `boolean`).

## Brechas frente al contrato

| # | Brecha | Requisito | Impacto |
| --- | --- | --- | --- |
| G1 | Por implementar en la unión `SlugField` (hoy `FieldType` con props sueltas) | R1 | Tipado |
| G2 | Sin `validateConfig` de `useAsSlug` existente en la colección | R4 | Config inválida silenciosa |
| G3 | Sin UI (label lock/regenerar) en el Admin | R5 | UX (pendiente Fase UI) |
| G4 | `slugify` sin `req` (no expuesto por capa de operaciones) | R2 | Args incompletos |
| G5 | Flag hoy `boolean` vs. `checkbox` | R5 | Renombrado transversal |

## Enfoque de implementación

- **G1/G5**: se cubren con common Fases 0–1 (renombrado + unión).
- **G2**: regla en `validateConfig`: `useAsSlug` ∈ nombres de la colección (después de sanitize/reinjection).
- **G3**: `SlugField.svelte` (input + checkbox de bloqueo + botón regenerar) cuando existe la Fase UI.
- **G4**: dejar `req` opcional; cuando la capa de operaciones exponga request se completa la firma.

## Orden sugerido

1. Common Fase 0/1 (renombrado + unión).
2. `validateConfig` de `useAsSlug`.
3. UI del slug (con Fase UI).

## Riesgos

- El flag inyectado y los nombres derivados deben sobrevivir al sanitize/serialización (no perder el `hidden`).
- La regeneración no debe sobreescribir un slug manual en PATCH parcial (el estado del flag se hereda correctamente: revisar el caso flag ausente + `existing`).