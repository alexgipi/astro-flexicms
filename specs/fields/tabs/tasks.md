# Tasks Tabs Field — FlexiCMS

Checklist de ejecución. Ver `plan.md` para el enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-09-23
- **Estado:** núcleo implementado y verificado (con common Fases 1 y 3 y `../group/`); UI fina de pestañas pendiente.

## Fase 1 — Tipos y config (con common Fase 1)

- [x] `TabsField` en la unión (tabs requeridas)
- [x] `validateConfig`: `tabs` no vacío, `label` presente

## Fase 2 — Persistencia (con `../group/`)

- [x] Tab sin `name` → campos planos en el padre (fixture real `prop_id`/`prop_active` planos, harness verde)
- [x] Tab con `name` → contenedor (group) con paths validados (tab `seo` → `group` seo; SSR + fixture real)

## Fase 3 — UI

- [x] `TabsField.svelte` (pestañas nativas SSR, sin JS pesado)
- [x] `condition`/admin comunes aplicados al conjunto

## Fase 4 — Verificación

- [x] `GET /api/posts` estructura correcta (planos + `seo` objeto)
- [x] Required de una tab vacío devuelve error (vía common validación)
- [x] SSR `astro build` pasa con el fixture `tabs`
- [ ] Navegación fina entre pestañas sin perder valores (interacción cliente)