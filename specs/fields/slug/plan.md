# Plan Slug Field — FlexiCMS

Análisis de la implementación actual frente al contrato (`spec.md`) y enfoque para completar las brechas.

- **Última actualización:** 2026-10-12
- **Estado:** ✅ Implementado (Opción 2); edit refleja el flag persistido y el default true solo aplica si falta. Pendientes: cobertura E2E de PATCH y colisión `unique`.

## Estado actual (implementado)

- `SlugFieldType` en `src/lib/flexi/types.ts`, mapeado a `TEXT`/`string`.
- `src/lib/slug.ts`:
  - `generateFieldName` / `injectSlugFields` (flag `checkbox` hidden `{name}_generateSlug` o `checkboxName`).
  - `slugFields`, `applySlugAutogenerate` (POST/PATCH con `existing` y `flagInBody`).
- `effectiveUnique` / `withEffectiveUnique` para `disableUnique`.
- Los adapters eliminan el índice único simple legado cuando `disableUnique` pasa a estar activo.
- `slugify` configurable (`defaultSlugify` por defecto, `src/lib/slugify.ts`), con `data` y `req` opcional en args.
- `slugify` serializado al Admin (`toClientField`) y rehidratado (`rehydrateFieldFunction`) → la regeneración del cliente usa la misma función.
- `validateConfig`: `useAsSlug` existe y es string, `checkboxName` válido y sin colisión, `useAsSlug`/`slugify` solo en `type: 'slug'`.
- Choque `unique` → error legible vía `packages/db/src/errors.ts`.
- `SlugField.svelte`: input (readonly con autogeneración activa) + checkbox + botón Regenerar.
- `slugAutogenDefaults` inicializa el checkbox desde el flag de la fila raw antes del populate/strip de hidden fields; `false` se conserva y null/ausente se interpreta como default true.
- `applySlugAutogenerate` en PATCH conserva sólo un `false` explícitamente persistido; un flag null/ausente de filas legacy aplica el default automático.

## Brechas frente al contrato

| # | Brecha | Requisito | Impacto |
| --- | --- | --- | --- |
| — | Ninguna de implementación | — | — |
| G1 | `req` no lo pasan todos los puntos de llamada a `slugify` | R2 | Args incompletos en algunos flujos |
| G2 | Cobertura E2E de PATCH y de la colisión `unique` (create ya cubierto en `test/local-api/local-api-test.int.spec.ts`) | DoD | QA |

## Decisiones de diseño

- **`disableUnique` como noción de `unique` efectivo**: en lugar de sprinklear `if (!disableUnique)` en la generación de índices, el campo se normaliza una vez con `withEffectiveUnique`. Así la BD y el Admin ven el mismo `unique`, y cualquier consumidor futuro hereda la regla.
- **Botón Regenerar siempre disponible**: en Payload solo aparece al bloquear el campo, porque la autogeneración automática ya refresca el valor. En FlexiCMS el valor solo se recalcula al guardar, así que el botón es útil con la autogeneración activa; conectar su acción a `onRegenerate` (y no a `onSourceSlug`) evita que desaparezca al cambiar el flag.
- **Un solo `slugify` para cliente y servidor**: serializar la función evita duplicar la lógica de normalización en el Admin, que era la fuente de discrepancias (p.ej. diacríticos en el navegador).
- **Nombres reservados por campo, no por colección**: `{name}_generateSlug` admite varios slugs por colección; `checkboxName` permite incluso un flag compartido.

## Orden sugerido (completado)

1. Common Fase 0/1 (renombrado + unión). ✅
2. `validateConfig` de `useAsSlug`/`checkboxName`. ✅
3. UI del slug + `slugify` en el cliente. ✅
4. `disableUnique` efectivo. ✅

## Riesgos

- ~~El flag inyectado debe sobrevivir al sanitize/serialización~~ → cubierto: se inyecta antes de serializar y el Admin lo manda explícitamente.
- La regeneración no debe sobreescribir un slug manual en PATCH parcial → cubierto por la herencia del flag desde `existing`; verificado en `pnpm test:fields:option2`.
