# Plan Collapsible Field — FlexiCMS

Análisis de la implementación actual frente al contrato (`spec.md`) y enfoque para completar las brechas.

- **Última actualización:** 2026-09-27
- **Estado:** implementado y verificado (con common Fases 1 y 3, y `../group/` para `admin.initCollapsed`). Transparente a datos.
- **Prerrequisito:** infraestructura común + renderizador de campos (common Fase 3). ✅

## Estado actual (implementado)

- `CollapsibleFieldType` en la unión de `src/lib/flexi/types.ts` y componente de collapsible en el Admin (header + toggle + contenido), con `admin.initCollapsed`.
- Transparente a datos: los hijos se guardan planos con sus paths normales.

## Brechas frente al contrato

Sin brechas: G1 (tipado) y G2 (UI) cerradas.

## Enfoque de implementación

- Bajo riesgo: tipado + `Collapsible.svelte` (header + toggle + content), reutilizable también para filas de `array`/`blocks`.

## Orden sugerido

1. Tipos + `validateConfig` (`label`/`fields` requeridos). ✔
2. Componente `Collapsible.svelte` compartido (se reusa en array/blocks). ✔

## Riesgos

- Ninguno relevante: no afecta a datos.