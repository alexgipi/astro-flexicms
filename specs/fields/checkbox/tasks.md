# Tasks Checkbox Field — FlexiCMS

Checklist de ejecución. Ver `plan.md` para el enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-09-19
- **Estado:** ✅ implementado (Oleada A).

## Fase 1 — Renombrado (con common Fase 0)

- [x] `boolean → checkbox` en `types.ts`, `casting.ts`, `postgres.ts`, `mongo.ts`, `Dashboard.svelte`, `flexicms.config.ts`
- [x] `CheckboxField` en la unión (common Fase 1)

## Fase 2 — Validación

- [x] `required` valida presencia (no valor `true`) en server
- [x] Ídem en cliente (onChange/submit)

## Fase 3 — UI (requiere common Fase 3)

- [x] Toggle del checkbox (input `type=checkbox` dentro de `FieldWrapper` en `DocForm`/`GlobalView`; sin componente separado), con label, description y readOnly/disabled desde `FieldWrapper`
- [x] `condition` muestra/oculta

## Fase 4 — Comportamiento de form

- [x] `defaultValue` prefill del toggle al crear

## Fase 5 — Verificación

- [x] `GET /api/posts` expone los booleanos como `true`/`false` (`published`, `show_subtitle`)
- [ ] Crear/editar desde el Admin persiste el boolean — pendiente de e2e con Admin autenticado (el flujo anónimo responde 403)
- [x] `required` no bloquea guardar con `false` (sí con ausencia) — cubierto por asserts