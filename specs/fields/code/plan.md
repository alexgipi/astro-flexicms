# Plan Code Field — FlexiCMS

Análisis de la implementación actual frente al contrato (`spec.md`) y enfoque para completar las brechas.

- **Última actualización:** 2026-09-19
- **Estado:** ✅ implementado (Oleada A): textarea mono con `admin.language` propagado. Pendientes: `admin.editorOptions` y resaltado/etiqueta del language en la UI.
- **Prerrequisito:** infraestructura común (`specs/fields/common/*`). ✅

## Estado actual (implementado)

- `CodeField` en la unión; casting/BD = `text` (`TEXT`/`string`).
- `admin.language` en `CodeAdminOptions`, serializado en form-meta.
- Validación required en server/cliente (`defaultValidateType`).
- UI: textarea monospace reutilizando `TextField` (`mono` + `admin.language` propagado); sin resaltado ni etiqueta visual.

## Brechas frente al contrato

| # | Brecha | Requisito | Impacto |
| --- | --- | --- | --- |
| G1 | ✅ `CodeField` en la unión | R1 | Resuelto |
| G2 | ✅ `admin.language` tipado y propagado | R2 | Resuelto (parcial; `admin.editorOptions` pendiente) |
| G3 | ✅ Validación required (server + cliente) | R3 | Resuelto |
| G4 | ✅ Editor textarea monospace en el Admin | R2 | Resuelto (degrade) |
| G5 | ❌ Resaltado de sintaxis / etiqueta de `admin.language` en la UI | R2 | Pendiente |

## Enfoque de implementación

- Es un `textarea` con monospace + `admin.language`. Se implementa encima de `TextareaField` (spec de `text`).
- El highlight es opcional: envolver en un componente que degrade a textarea sin librería.

## Orden sugerido

1. Tipos y casting con common Fase 1.
2. Validación required.
3. `CodeField.svelte` (monospace; highlight si hay librería).

## Riesgos

- Dependencia opcional de resaltado: no debe bloquear la funcionalidad core del campo.