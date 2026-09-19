# Plan Tabs Field — FlexiCMS

Análisis de la implementación actual frente al contrato (`spec.md`) y enfoque para completar las brechas.

- **Última actualización:** 2026-09-18
- **Estado:** tipo no implementado.
- **Prerrequisito:** infraestructura común + renderizador de campos (common Fase 3), más `../group/` (path y persistencia de contenedores).

## Estado actual (implementado)

- No existe `tabs`.

## Brechas frente al contrato

| # | Brecha | Requisito | Impacto |
| --- | --- | --- | --- |
| G1 | No existe `TabsField` en la unión | R1 | Tipado |
| G2 | Sin persistencia plana/contenedores por tab | R1.2/R1.3 | Datos |
| G3 | Sin UI de pestañas | R4 | UX |

## Enfoque de implementación

- **G2**: reutiliza el mecanismo del `group` (contenedor con `name` = group; sin `name` = campos planos del padre).
- **G3**: layout de pestañas en `FieldWrapper` (componente `TabsField.svelte` con tabs nativas).

## Orden sugerido

1. Tipos (con common Fase 1).
2. Normalización a paths (con `group`).
3. UI de pestañas.

## Riesgos

- Confusión entre `name` del field `tabs` y la `name` de cada tab: clarificar en la UI y en la doc interna.