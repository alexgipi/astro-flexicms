# Tasks Collapsible Field — FlexiCMS

Checklist de ejecución. Ver `plan.md` para el enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-12-20
- **Estado:** implementado y verificado (common Fases 1 y 3, `../group/` para `admin.initCollapsed`, y label dinámico `({ data, path })` en collapsible). Transparente a datos.

## Fase 1 — Tipos (con common Fase 1)

- [x] `CollapsibleField` en la unión
- [x] `label`/`fields` requeridos; `admin.initCollapsed`
- [x] `validateConfig`: `label` (estático o función) y `fields` no vacío; función solo permitida en `collapsible`

## Fase 2 — UI

- [x] `Collapsible.svelte` compartido (header+toggle+content, `initCollapsed`), transparente a datos (paths normales — harness `paths` verde)
- [ ] Aplicarlo también a filas de `array`/`blocks` (reutilización fina de UI)

## Fase 3 — Verificación

- [x] Los campos internos se guardan con paths normales del padre
- [x] Plegar/desplegar conserva valores (SSR build + harness verdes)
- [x] Label dinámico: `FieldLabelFunction` en tipos (`data: Record<string, any>`), validación, `toClientField` serializa `labelFunction`, `FormFieldMeta` la propaga, `resolveFieldLabel` evalúa con `{ data, path }`, `collapsibleContentData` limita `data` a los campos del collapsible, `CollapsibleField.svelte` lo pinta reactivo/localizado con fallback y `describeFieldErrors` lo usa
- [x] Pruebas: `pnpm --filter flexicms-test-suite exec vitest run core/unit/collapsible-label.unit.spec.ts astro/ssr/collapsible-label-ssr.spec.ts` y `pnpm --filter @flexicms/{core,astro} typecheck`