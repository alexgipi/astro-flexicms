# Plan Slug Field — FlexiCMS

Análisis de la implementación actual frente al contrato (`spec.md`) y enfoque para completar las brechas.

- **Última actualización:** 2026-11-28
- **Estado:** ✅ Lock/unlock + Generate (sin escritura en vivo); flag renombrado a `{name}_locked`.

## Estado actual (implementado)

- `SlugFieldType` en `src/lib/flexi/types.ts`, mapeado a `TEXT`/`string`.
- `src/lib/slug.ts`:
  - `generateFieldName` / `injectSlugFields` (flag hidden `{name}_locked`, default false; `lockName`, con alias deprecated `checkboxName`).
  - `slugFields`, `applySlugAutogenerate` (POST/PATCH normaliza el estado; no genera valores).
- `effectiveUnique` / `withEffectiveUnique` para `disableUnique`.
- Los adapters eliminan el índice único simple legado cuando `disableUnique` pasa a estar activo.
- `slugify` configurable (`defaultSlugify` por defecto, `src/lib/slugify.ts`), con `data` y `req` opcional en args.
- `slugify` serializado al Admin (`toClientField`) y rehidratado (`rehydrateFieldFunction`) → lo ejecuta solo la acción explícita del botón.
- `validateConfig`: `useAsSlug` existe y es string, `lockName`/`checkboxName` válidos y sin colisión, `useAsSlug`/`slugify` solo en `type: 'slug'`.
- Choque `unique` → error legible vía `packages/db/src/errors.ts`.
- `SlugField.svelte`: input + Lock/Unlock + Generate; no checkbox.
- `slugAutogenDefaults` inicializa el bloqueo desde el flag raw; nuevos documentos empiezan desbloqueados.
- `applySlugAutogenerate` en POST/PATCH no reescribe el slug, incluso en autosave; el valor solo cambia por la acción explícita del Admin.

## Brechas frente al contrato

| # | Brecha | Requisito | Impacto |
| --- | --- | --- | --- |
| — | Ninguna de implementación del comportamiento manual | — | — |
| G1 | `req` no lo pasan todos los puntos de llamada a `slugify` | R2 | Args incompletos en algunos flujos |
| G2 | Cobertura E2E de PATCH y de la colisión `unique` (create ya cubierto en `test/local-api/local-api-test.int.spec.ts`) | DoD | QA |

## Decisiones de diseño

- **`disableUnique` como noción de `unique` efectivo**: en lugar de sprinklear `if (!disableUnique)` en la generación de índices, el campo se normaliza una vez con `withEffectiveUnique`. Así la BD y el Admin ven el mismo `unique`, y cualquier consumidor futuro hereda la regla.
- **Regeneración explícita**: el valor fuente no altera el slug al teclear ni al guardar/autosalvar; solo el botón `Generate` llama al `slugify` serializado.
- **Un solo `slugify` en Admin**: serializar la función evita duplicar la lógica de normalización.
- **Nombres reservados por campo**: `{name}_locked` admite varios slugs; `lockName` permite nombres personalizados (`checkboxName` queda deprecated).

## Orden sugerido (completado)

1. Common Fase 0/1 (renombrado + unión). ✅
2. `validateConfig` de `useAsSlug`/`checkboxName`. ✅
3. UI del slug + `slugify` en el cliente. ✅
4. `disableUnique` efectivo. ✅

## Riesgos

- ~~El flag inyectado debe sobrevivir al sanitize/serialización~~ → cubierto: se inyecta antes de serializar y el Admin lo manda explícitamente.
- La regeneración no debe sobreescribir un slug manual en PATCH parcial → cubierto por la herencia del flag desde `existing`; verificado en `pnpm test:fields:option2`.
