# Plan Text Field — FlexiCMS

Análisis de la implementación actual frente al contrato (`spec.md`) y enfoque para completar las brechas.

- **Última actualización:** 2026-09-27
- **Estado:** ✅ Implementado como banco de pruebas (Oleada A). Pendientes transversales: `hasMany` y opciones de layout (`width`/`position`). El renderizador anidado ya está implementado en `common`.
- **Prerrequisito:** infraestructura común (`specs/fields/common/*`). ✅

## Estado actual (implementado)

- `text`/`textarea` en `FieldType` y en la unión `Field`, con `TextAdminOptions`/`TextareaAdminOptions` (`src/lib/flexi/types.ts`).
- Validación default (required → minLength → maxLength) y `validate` custom en server y cliente (`src/lib/validation.ts`, `DocForm.svelte`, `GlobalView.svelte`).
- `condition` reactiva, `defaultValue` estático/función y prefill, serialización `{ __flexicmsFn }` (`src/lib/flexi/client-field.ts`).
- En el Admin: `TextField.svelte` + `FieldWrapper.svelte` en forms de colección y global (placeholder, rows, readOnly, description).

## Brechas frente al contrato

| # | Brecha | Requisito | Impacto |
| --- | --- | --- | --- |
| G1 | `hasMany` en `text` | common R8 | Decisión de scope pendiente |
| G2 | `width`/`position`/`style`/`className` (layout) | common R2 | Requiere renderizador de filas/columnas |
| G3 | `condition`/`validate` en campos anidados (`array`/`blocks`/`group`) | common R4/R5 | Parcial: el renderizador anidado existe; falta propagar `condition`/`validate` por path en contenedores |

## Enfoque de implementación ✅

`text` se implementó encima de la infraestructura común (Fases 1–6 de `common/tasks.md`) como banco de pruebas:

- renderizado en `FieldWrapper` + `TextField.svelte`,
- `condition` reactiva,
- `validate` (default y custom) en cliente y server,
- `defaultValue` (estático y función) en create y en el form.

## Orden ejecutado

1. Tipos: `TextField`/`TextareaField` + opciones admin por tipo.
2. `minLength`/`maxLength`/`placeholder`/`rows` tipados y serializados.
3. Validación default reutilizable (`defaultValidateType`) + `validate` custom.
4. `TextField.svelte` + `FieldWrapper.svelte` integrados en `DocForm`/`GlobalView` (draft = store plano).
5. `condition`, `validate` custom, `defaultValue` (server + cliente).

## Riesgos ✅

- La validación default está compartida entre servidor y cliente sin duplicar lógica (server en `src/lib/validation.ts`; cliente en los componentes, misma semántica).
- La infraestructura común es genérica: el resto de campos reutilizará `client-field.ts`, `validation.ts`, `FieldWrapper`/`TextField`.

## Verificación (2026-09-18)

- `pnpm typecheck`, `pnpm build` OK.
- Script `tsx` de asserts sobre config real: sanitize, serialización (condition/validate/defaultValue), required, minLength, validate custom, defaultValue función.
- Dev server: `GET /api/posts` con columnas nuevas (`subtitle`, `show_subtitle`, `attribution`); POST anónimo sigue `403`; página global renderiza con `toClientField` y assert dev sin errores.