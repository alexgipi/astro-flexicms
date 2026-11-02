# Tasks Slug Field — FlexiCMS

Checklist de ejecución. Ver `plan.md` para el enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-10-12
- **Estado:** ✅ Implementado (Opción 2); edit refleja el flag persistido y el default true solo aplica si falta. Pendientes: cobertura E2E de PATCH y colisión `unique`.

## Fase 1 — Integración con la unión (requiere common Fase 0/1)

- [x] `SlugFieldType` en la unión (`src/lib/flexi/types.ts`)
- [x] Flag usa `checkbox` tras el renombrado (common Fase 0)
- [x] Flag oculto inyectado con `defaultValue: true`; solo `false` persistido desactiva autogeneración.
- [x] Casting/DB: sigue como `text` (`TEXT`/`string`)

## Fase 2 — Config y validación

- [x] `validateConfig`: `useAsSlug` ∈ campos de la colección y de tipo string
- [x] `validateConfig`: `checkboxName` string válido y sin colisión con otro campo
- [x] `validateConfig`: `useAsSlug`/`slugify` rechazados fuera de `type: 'slug'`
- [x] `defaultSlugify` documentado (NFD, diacríticos, `-`)
- [x] Comprobación PATCH: flag ausente + `existing` no sobreescribe slug manual
- [x] PATCH legacy con flag `null`/ausente mantiene autogeneración por default.
- [x] `disableUnique`: sin índice `unique` (`schemaFields`) ni hint Admin (`toClientField`); al sincronizar se eliminan índices únicos simples legados (`packages/db/src/{postgres,mongo}.ts`, `test/versions/versions-adapter.int.spec.ts`)

## Fase 3 — UI (requiere Fase UI de common)

- [x] `SlugField.svelte`: input + checkbox bloqueo + botón regenerar
- [x] Botón Regenerar conectado desde `FieldRenderer` (`onRegenerate`), no condicionado al flag
- [x] Regeneración cliente con el `slugify` del campo (serializado + rehidratado)
- [x] `checkboxName` custom en el label del checkbox y en el flag oculto

## Fase 4 — Verificación

- [x] Checks automáticos: `pnpm test:fields:option2` (generación, PATCH, flag custom, `disableUnique`, `slugify`)
- [x] Check de estado Admin: true/false/null/ausente del flag almacenado produce el checkbox correcto en edit.
- [ ] `GET /api/posts` devuelve el slug generado (y el flag oculto no sale en la API)
- [ ] Cambiar `title` y guardar regenera el slug (flag true)
- [ ] Con flag false, el slug manual no se toca
- [ ] `unique` choca → error legible
