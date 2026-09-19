# Plan Collapsible Field — FlexiCMS

Análisis de la implementación actual frente al contrato (`spec.md`) y enfoque para completar las brechas.

- **Última actualización:** 2026-09-18
- **Estado:** tipo no implementado.
- **Prerrequisito:** infraestructura común + renderizador de campos (common Fase 3).

## Estado actual (implementado)

- No existe `collapsible`.

## Brechas frente al contrato

| # | Brecha | Requisito | Impacto |
| --- | --- | --- | --- |
| G1 | No existe `CollapsibleField` en la unión | R1 | Tipado |
| G2 | Sin UI de collapsible | R2/R4 | UX |

## Enfoque de implementación

- Bajo riesgo: tipado + `Collapsible.svelte` (header + toggle + content), reutilizable también para filas de `array`/`blocks`.

## Orden sugerido

1. Tipos + `validateConfig` (`label`/`fields` requeridos).
2. Componente `Collapsible.svelte` compartido (se reusa en array/blocks).

## Riesgos

- Ninguno relevante: no afecta a datos.