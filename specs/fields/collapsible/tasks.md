# Tasks Collapsible Field — FlexiCMS

Checklist de ejecución. Ver `plan.md` para el enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-09-18
- **Estado:** requiere common (Fases 1 y 3).

## Fase 1 — Tipos (con common Fase 1)

- [ ] `CollapsibleField` en la unión (`src/lib/flexi/types.ts`)
- [ ] `label`/`fields` requeridos; `admin.initCollapsed`
- [ ] `validateConfig`: `label` y `fields` no vacío

## Fase 2 — UI

- [ ] `Collapsible.svelte` compartido (header+toggle+content, `initCollapsed`)
- [ ] Aplicarlo también a filas de `array`/`blocks`

## Fase 3 — Verificación

- [ ] Los campos internos se guardan con paths normales del padre
- [ ] Plegar/desplegar conserva valores