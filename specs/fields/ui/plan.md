# Plan UI Field — FlexiCMS

Análisis de la implementación actual frente al contrato (`spec.md`) y enfoque para completar las brechas.

- **Última actualización:** 2026-09-18
- **Estado:** tipo no implementado.
- **Prerrequisito:** infraestructura común + renderizador de campos (common Fase 3).

## Estado actual (implementado)

- No existe `ui`.

## Brechas frente al contrato

| # | Brecha | Requisito | Impacto |
| --- | --- | --- | --- |
| G1 | No existe `UIField` en la unión | R1 | Tipado |
| G2 | Sin render del widget | R4 | UX |
| G3 | `admin.components.*` fuera de scope | R9 | Limita a contenido estático |

## Enfoque de implementación

- Bajo riesgo: tipado + render de HTML sanitizado en el Admin.
- `toClientField` lo serializa como nodo sin valor (el Admin nunca espera `value`).

## Orden sugerido

1. Tipos + `validateConfig` (permitir en cualquier posición).
2. `UIField.svelte` (sanitize del HTML).
3. Exclusiones de serialización/persistencia.

## Riesgos

- XSS: el HTML de `admin.description` debe sanitizarse antes de render (el config es del desarrollador, pero defensa en profundidad).