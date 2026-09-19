# Tasks Tabs Field — FlexiCMS

Checklist de ejecución. Ver `plan.md` para el enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-09-18
- **Estado:** requiere common (Fases 1 y 3) y `group` para contenedores.

## Fase 1 — Tipos y config (con common Fase 1)

- [ ] `TabsField` en la unión (`src/lib/flexi/types.ts`)
- [ ] `tabs: { label, name?, fields }[]` requerido
- [ ] `validateConfig`: `tabs` no vacío, `label` presente

## Fase 2 — Persistencia (con `../group/`)

- [ ] Tab sin `name` → campos planos en el padre
- [ ] Tab con `name` → contenedor (group) con paths validados

## Fase 3 — UI

- [ ] `TabsField.svelte` (pestañas nativas, sin JS pesado)
- [ ] `condition`/admin comunes aplicados al conjunto

## Fase 4 — Verificación

- [ ] `GET /api/posts` devuelve la estructura correcta (campos planos + `seo` objeto)
- [ ] Guardar con campo required de una tab vacío devuelve error
- [ ] Navegación entre pestañas sin perder valores