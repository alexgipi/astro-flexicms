# Tasks Slug Field — FlexiCMS

Checklist de ejecución. Ver `plan.md` para el enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-09-18
- **Estado:** autogeneración server-side ✅ implementada; pendiente integración con unión y UI.

## Fase 1 — Integración con la unión (requiere common Fase 0/1)

- [ ] `SlugField` en la unión (`src/lib/flexi/types.ts`)
- [ ] Flag usa `checkbox` tras el renombrado (common Fase 0)
- [ ] Casting/DB: sigue como `text` (`TEXT`/`string`)

## Fase 2 — Config y validación

- [ ] `validateConfig`: `useAsSlug` ∈ campos de la colección
- [ ] `defaultSlugify` documentado (NFD, diacríticos, `-`)
- [ ] Comprobación PATCH: flag ausente + `existing` no sobreescribe slug manual

## Fase 3 — UI (requiere Fase UI de common)

- [ ] `SlugField.svelte`: input + checkbox bloqueo + botón regenerar
- [ ] Regeneración cliente reutiliza `defaultSlugify` (serializado)

## Fase 4 — Verificación

- [ ] `GET /api/posts` devuelve el slug generado (y el flag oculto no sale en la API)
- [ ] Cambiar `title` y guardar regenera el slug (flag true)
- [ ] Con flag false, el slug manual no se toca
- [ ] `unique` choca → error legible