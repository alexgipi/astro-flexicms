# Plan Row Field — FlexiCMS

Análisis de la implementación actual frente al contrato (`spec.md`) y enfoque para completar las brechas.

- **Última actualización:** 2026-09-27
- **Estado:** implementado y verificado (con common Fases 1 y 3). Transparente a datos: los hijos se guardan planos con sus paths normales.
- **Prerrequisito:** infraestructura común + renderizador de campos (common Fase 3). ✅

## Estado actual (implementado)

- `RowFieldType` en la unión de `src/lib/flexi/types.ts` y render en el Admin con el contenedor de layout.
- Sin cambios en casting/BD.

## Brechas frente al contrato

| # | Brecha | Requisito | Impacto |
| --- | --- | --- | --- |
| ~~G1~~ | ~~No existe `RowField` en la unión~~ | R1 | Cerrada |
| G2 | Validación final con suma exacta de `width` = 100% | R4 | UI fina pendiente |

## Enfoque de implementación

- Bajo riesgo: solo tipado + layout. Los campos se renderizan con sus width en un contenedor flex.
- Sin cambios en casting/BD (transparente a datos).

## Orden sugerido

1. Tipos + `validateConfig` (`fields` no vacío). ✔
2. `RowField.svelte` (contenedor flex, reutilizable con `width`, `position`). ✔

## Riesgos

- Ninguno relevante: no afecta a datos ni queries.