# Plan Join Field — FlexiCMS

Análisis de la implementación actual frente al contrato (`spec.md`) y enfoque para completar las brechas.

- **Última actualización:** 2026-09-18
- **Estado:** tipo no implementado y **bloqueado** por la arquitectura de Local API (aún no existe).
- **Prerrequisitos:** infraestructura común, `relationship` (lado directo) y capa de queries + auth.

## Estado actual (implementado)

- No existe `join`.
- `relationship` inversa no se puede resolver sin una capa de read reutilizable (hoy REST resuelve el forward populate con `populate.ts`; no hay endpoint para "docs que apuntan a este id").

## Brechas frente al contrato

| # | Brecha | Requisito | Impacto |
| --- | --- | --- | --- |
| G1 | No existe `JoinField` en la unión ni config | R1 | Tipado |
| G2 | Sin capa interna tipo Local API para resolverlo | R4 | Bloqueante |
| G3 | Sin validación de `on`/`collection` | R3 | Config inválida |
| G4 | Sin resolución en read (pag., where, populate) | R4 | API |

## Enfoque de implementación

- **G2 (bloqueante)**: crear la capa de queries/read reutilizable que sirva REST y futuro Local API (roadmap de Local API). Sin ella no hay `join`.
- **G1/G3**: tipado y `validateConfig` pueden adelantarse (bajo riesgo).
- **G4**: resolver en el read del documento: `query(collection, { where: { [on]: { equals: id } }, limit: defaultLimit, depth: maxDepth })` + acceso.

## Orden sugerido

1. (Bloqueante) Arquitectura de Local API / capa de read reutilizable.
2. Tipos + validación de config.
3. Resolución en read con paginación y acceso.

## Riesgos

- Rendimiento N+1 si se resuelve un `join` grande por documento: añadir paginación (`defaultLimit`) desde el inicio y documentar el uso.
- El `where` combinado debe mantener el parser de queries sin divergencias.