# Tasks Collapsible Field — FlexiCMS

Checklist de ejecución. Ver `plan.md` para el enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-09-23
- **Estado:** implementado y verificado (con common Fases 1 y 3, y `../group/` para `admin.initCollapsed`).

## Fase 1 — Tipos (con common Fase 1)

- [x] `CollapsibleField` en la unión
- [x] `label`/`fields` requeridos; `admin.initCollapsed`
- [x] `validateConfig`: `label` y `fields` no vacío

## Fase 2 — UI

- [x] `Collapsible.svelte` compartido (header+toggle+content, `initCollapsed`), transparente a datos (paths normales — harness `paths` verde)
- [ ] Aplicarlo también a filas de `array`/`blocks` (reutilización fina de UI)

## Fase 3 — Verificación

- [x] Los campos internos se guardan con paths normales del padre
- [x] Plegar/desplegar conserva valores (SSR build + harness verdes)