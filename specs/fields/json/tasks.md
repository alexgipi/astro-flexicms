# Tasks JSON Field — FlexiCMS

Checklist de ejecución. Ver `plan.md` para el enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-09-19
- **Estado:** ✅ implementado (Oleada A).

## Fase 1 — Tipos y BD (requiere common Fase 1)

- [x] `JsonField` en la unión (`src/lib/flexi/types.ts`)
- [x] Columna `JSONB` en `postgres.ts`; objeto anidado en `mongo.ts`
- [x] Casting: preservar objetos/arrays; `JSON.parse` si llega string

## Fase 2 — Validación

- [x] Round-trip serializable en server y cliente (inline en `defaultValidateType`; sin helper `json()` exportado)
- [x] `required` no admite `null`/`undefined`

## Fase 3 — UI

- [x] `JsonField.svelte` (textarea mono con validación JSON y prettify al blur)

## Fase 4 — Verificación

- [x] `GET /api/posts` devuelve `metadata` como JSON tal cual (cubierto por asserts + migración de columnas)
- [x] Guardar JSON inválido devuelve error (cubierto por asserts)
- [x] Persistir objetos/arrays anidados sin pérdida (assert añadido)