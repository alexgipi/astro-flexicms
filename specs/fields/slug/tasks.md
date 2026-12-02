# Tasks Slug Field — FlexiCMS

Checklist de ejecución. Ver `plan.md` para el enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-11-28
- **Estado:** ✅ Lock/unlock + Generate (sin escritura en vivo); flag renombrado a `{name}_locked`.

## Fase 1 — Integración con la unión (requiere common Fase 0/1)

- [x] `SlugFieldType` en la unión (`src/lib/flexi/types.ts`)
- [x] Flag hidden `{name}_locked`, default `false` (unlocked).
- [x] Casting/DB: sigue como `text` (`TEXT`/`string`)

## Fase 2 — Config y validación

- [x] `validateConfig`: `useAsSlug` ∈ campos de la colección y de tipo string
- [x] `validateConfig`: `lockName` string válido y sin colisión con otro campo (`checkboxName` alias deprecated)
- [x] `validateConfig`: `useAsSlug`/`slugify` rechazados fuera de `type: 'slug'`
- [x] `defaultSlugify` documentado (NFD, diacríticos, `-`)
- [x] Comprobación PATCH: flag ausente + `existing` no sobreescribe slug manual
- [x] POST/PATCH/autosave no regeneran automáticamente; preservan el valor del slug.
- [x] `disableUnique`: sin índice `unique` (`schemaFields`) ni hint Admin (`toClientField`); al sincronizar se eliminan índices únicos simples legados (`packages/db/src/{postgres,mongo}.ts`, `test/versions/versions-adapter.int.spec.ts`)

## Fase 3 — UI (requiere Fase UI de common)

- [x] `SlugField.svelte`: input + Lock/Unlock + Generate, sin checkbox
- [x] Solo el botón Generate regenera; escribir en el source no modifica el slug
- [x] Regeneración cliente con el `slugify` del campo (serializado + rehidratado)
- [x] `lockName` custom en el flag oculto

## Fase 4 — Verificación

- [x] Checks automáticos: `pnpm test:fields:option2` (no-regeneración, PATCH, flag custom, `disableUnique`, `slugify`)
- [x] Estado Admin: se refleja el lock persistido; legacy `generateSlug` mantiene estado visual.
- [ ] `GET /api/posts` devuelve el slug generado (y el flag oculto no sale en la API)
- [x] Cambiar `title` y autosalvar no regenera el slug; solo Generate lo cambia
- [ ] Cobertura HTTP: regeneración explícita seguida de guardado
- [ ] `unique` choca → error legible
