# Plan Tabs Field — FlexiCMS

Análisis de la implementación actual frente al contrato (`spec.md`) y enfoque para completar las brechas.

- **Última actualización:** 2026-09-27
- **Estado:** núcleo implementado y verificado (con common Fases 1 y 3 y `../group/`). UI fina de pestañas pendiente.
- **Prerrequisito:** infraestructura común + renderizador de campos (common Fase 3) ✅, más `../group/` (path y persistencia de contenedores) ✅

## Estado actual (implementado)

- `TabsFieldType` en la unión de `src/lib/flexi/types.ts` y normalización a paths: tab **con nombre** → `group` sintético; tab **anónima** → campos planos del padre.
- Render en el Admin con el renderizador recursivo (`FieldRenderer`).

## Brechas frente al contrato

| # | Brecha | Requisito | Impacto |
| --- | --- | --- | --- |
| ~~G1~~ | ~~No existe `TabsField` en la unión~~ | R1 | Cerrada |
| ~~G2~~ | ~~Sin persistencia plana/contenedores por tab~~ | R1.2/R1.3 | Cerrada |
| G3 | UI fina de pestañas | R4 | UX |

## Enfoque de implementación

- **G2**: reutiliza el mecanismo del `group` (contenedor con `name` = group; sin `name` = campos planos del padre). ✔
- **G3**: layout de pestañas en `FieldWrapper` (componente `TabsField.svelte` con tabs nativas) — pendiente la UI fina.

## Orden sugerido

1. Tipos (con common Fase 1). ✔
2. Normalización a paths (con `group`). ✔
3. UI de pestañas. ⚠️ UI fina pendiente

## Riesgos

- Confusión entre `name` del field `tabs` y la `name` de cada tab: clarificar en la UI y en la doc interna.