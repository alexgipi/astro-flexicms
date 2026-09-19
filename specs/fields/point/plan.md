# Plan Point Field — FlexiCMS

Análisis de la implementación actual frente al contrato (`spec.md`) y enfoque para completar las brechas.

- **Última actualización:** 2026-09-18
- **Estado:** tipo no implementado.
- **Prerrequisito:** infraestructura común (`specs/fields/common/*`).

## Estado actual (implementado)

- No existe `point` en la unión ni en adaptadores. No hay tipo geométrico en postgres/mongo configurado.

## Brechas frente al contrato

| # | Brecha | Requisito | Impacto |
| --- | --- | --- | --- |
| G1 | No existe `PointField` en la unión | R1 | Tipado |
| G2 | Sin casting/normalización a `[lng, lat]` | R1.1 | Datos inconsistentes |
| G3 | Sin validación de rangos | R3 | Coordenadas inválidas |
| G4 | Sin columna geo en BD | R4 | Persistencia |
| G5 | Sin queries geo (`near`/`within`) | R4 | API incompleta |

## Enfoque de implementación

- **G2/G3**: `castValue('point', v)` normaliza objeto→array; helper `point(value)` comparte validación server/cliente.
- **G4**: decisión de BD: `JSONB` con un check de 2 números (postgres) como mínimo viable; `POINT`/geoIndex como mejora (mongo `point` + `geoIndex`).
- **G5**: las queries geo se dejan como pendiente de la capa de queries (spec aparte).

## Orden sugerido

1. Tipos + casting + validación (con common Fase 1).
2. Columna en adaptadores (decisión G4).
3. Queries geo (bloqueadas por capa de queries).

## Riesgos

- El orden de índices confunde: documentar claramente `[lng, lat]` (índice 0 = longitud) en toda la implementación.
- Si la capa de queries aún no soporta geo, no aceptar peticiones `near`/`within` (devolver error explícito).