# Plan Row Field — FlexiCMS

Análisis de la implementación actual frente al contrato (`spec.md`) y enfoque para completar las brechas.

- **Última actualización:** 2026-09-18
- **Estado:** tipo no implementado.
- **Prerrequisito:** infraestructura común + renderizador de campos (common Fase 3).

## Estado actual (implementado)

- No existe `row`.

## Brechas frente al contrato

| # | Brecha | Requisito | Impacto |
| --- | --- | --- | --- |
| G1 | No existe `RowField` en la unión | R1 | Tipado |
| G2 | Sin render en fila (layout) | R4 | UX |

## Enfoque de implementación

- Bajo riesgo: solo tipado + layout. Los campos se renderizan con sus width en un contenedor flex.
- Sin cambios en casting/BD (transparente a datos).

## Orden sugerido

1. Tipos + `validateConfig` (`fields` no vacío).
2. `RowField.svelte` (contenedor flex, reutilizable con `width`, `position`).

## Riesgos

- Ninguno relevante: no afecta a datos ni queries.