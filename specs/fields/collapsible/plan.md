# Plan Collapsible Field — FlexiCMS

Análisis de la implementación actual frente al contrato (`spec.md`) y enfoque para completar las brechas.

- **Última actualización:** 2026-12-20
- **Estado:** implementado y verificado (common Fases 1 y 3, `../group/` para `admin.initCollapsed`, y label dinámico `({ data, path })` en collapsible). Transparente a datos.
- **Prerrequisito:** infraestructura común + renderizador de campos (common Fase 3). ✅

## Estado actual (implementado)

- `CollapsibleFieldType` en la unión de `packages/core/src/flexi/types.ts` y componente de collapsible en el Admin (header + toggle + contenido), con `admin.initCollapsed`.
- Transparente a datos: los hijos se guardan planos con sus paths normales.
- `label` admite `ConfiguredLabel | FieldLabelFunction`: validación (`validateConfig`), serialización (`toClientField` → `labelFunction`) y rehidratación/resolución reactiva (`resolveFieldLabel`) en `CollapsibleField.svelte` y `describeFieldErrors`, con `data` limitado al contenido del collapsible (`collapsibleContentData`).

## Brechas frente al contrato

Sin brechas: G1 (tipado), G2 (UI) y G3 (label dinámico) cerradas.

## Enfoque de implementación

- Bajo riesgo: tipado + `Collapsible.svelte` (header + toggle + content), reutilizable también para filas de `array`/`blocks`.

## Orden sugerido

1. Tipos + `validateConfig` (`label`/`fields` requeridos). ✔
2. Componente `Collapsible.svelte` compartido (se reusa en array/blocks). ✔
3. Label dinámico `({ data, path }) => ConfiguredLabel` (tipos, validación, serialización, resolución reactiva, errores, tests). ✔

## Riesgos

- Ninguno relevante: no afecta a datos.