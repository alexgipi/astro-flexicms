# Plan Group Field — FlexiCMS

Análisis de la implementación actual frente al contrato (`spec.md`) y enfoque para completar las brechas.

- **Última actualización:** 2026-09-19
- **Estado:** implementado y verificado (types/config, persistencia, paths/validación, UI, round-trip).

## Estado actual (implementado)

- `GroupFieldType` en la unión con opciones R2 y validación de config (`fields` requerido, recursión de nested fields).
- Persistencia JSONB (postgres) / objeto (mongo); casting recursivo `castGroup` (filtra `_key` y props extra) y `emptyValue('group') = {}`.
- Validación anidada con path completo (`address.city: El campo Ciudad es obligatorio`) en server y cliente.
- UI: `GroupEditor.svelte` (siempre abierto, sin collapsible; `admin.collapse` eliminado) con `FieldRenderer` recursivo; `formatDraftValue`/`serializeDraftValue`/`collectErrors` recursivos. El label exterior de `FieldWrapper` se oculta para `group`/`array` (solo se pinta el título del editor).

## Brechas frente al contrato

| # | Brecha | Requisito | Impacto |
| --- | --- | --- | --- |
| G1 | `findInvalidRelations` y `filterFieldsByAccess` no recorren grupos (consistente con `array`) | R2/R3 | Relaciones/access |

## Enfoque de implementación

- **G2**: JSONB/objeto + paths (`address.city`) integrados en casting/validate/form-meta/field-form.
- **G3**: `GroupEditor.svelte` sobre el `FieldRenderer` recursivo (mismo patrón que `ArrayEditor`/`BlockEditor`).

## Orden sugerido

1. Fase UI del common (renderizador recursivo).
2. Tipos + persistencia + paths (con common Fase 1 y adaptadores).
3. Render del grupo.

## Riesgos

- Los `paths` compuestos (`address.city`) deben funcionar en `casting`, `validate`, `access` (ya jerárquico) y en los errores de validación (mensaje con path completo).