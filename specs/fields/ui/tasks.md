# Tasks UI Field — FlexiCMS

Checklist de ejecución. Ver `plan.md` para el enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-10-01
- **Estado:** ampliación en curso; link dinámico implementado y verificado por tests, queda QA manual en navegador.

## Fase 1 — Tipos y serialización (con common Fase 1)

- [x] `UIFieldType` en la unión (`src/lib/flexi/types.ts`)
- [x] No aparece en casting/BD (sin valor)
- [x] `toClientField`: nodo sin `value`, `name: ''`
- [x] `validateConfig`: permitido en cualquier posición; rechaza `required`/`unique`/`index`/`defaultValue`/`validate`
- [x] Excluido de las columnas del listado (`form-meta.ts`)

## Fase 2 — UI

- [x] `UIField.svelte`: render del widget con sanitize allowlist (`src/lib/admin/ui-html.ts`)
- [x] `condition` y admin comunes aplicados
- [x] Key estable en el `{#each}` de `FieldRenderer`/`GlobalView` para nodos `ui` sin `name`
- [x] Excluido de draft/body en `DocForm` y `GlobalView` (`effectiveFields`)

## Fase 3 — Verificación

- [x] `GET /api/posts` no incluye el campo ui ni afecta el payload
- [x] El widget se renderiza en la vista de edición (fixture `ui` en `pages`)
- [x] Checks automáticos: `pnpm test:fields:option2` (allowlist, XSS, exclusiones de datos)
- [ ] Verificación manual en el navegador del render en la vista de edición

## Fase 4 — Link declarativo Admin

- [x] Añadir y validar `admin.link` en UI fields solo para URL-prefix HTTPS confiable; renderizar y copiar el URL.
- [x] Serializar metadata y pasar data draft a `UIField.svelte` sin incorporar functions.
- [x] Resolver `valuePath` sin prototipos y codificar el valor dinámico.
- [x] Tests de seguridad de URL/path (`pnpm test:fields:option2`) y typecheck/build SSR.
- [ ] Verificar manualmente el link en el navegador.

## Desviaciones

- `admin.components.*` (widgets React) fuera de scope: requiere el sistema de widgets del Admin (common R9).
