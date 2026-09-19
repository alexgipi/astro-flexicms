# Plan Depth — FlexiCMS

Análisis de la implementación actual frente al contrato (`spec.md`).

- **Última actualización:** 2026-09-09
- **Estado: ejecutado** — R1–R9 implementados y verificados. Pendiente: R10–R12 (Local API, bloqueado).

## Estado actual (implementado: R1–R9)

- `depth` en list: `parseQuery` (`src/pages/api/[col].ts`), default `flexicmsConfig.defaultDepth ?? 2`, validación entero `>= 0` → 400.
- `depth` en find-by-id (`src/pages/api/[col]/[id].ts`) y globals (`src/pages/api/globals/[global].ts`), con la misma validación.
- `depth=0` → relaciones como solo IDs: `populate` devuelve `docs` tal cual si `depth <= 0` (`src/lib/populate.ts`).
- `HARD_MAX_DEPTH = 8` en `src/lib/populate.ts`.
- `defaultDepth` en `FlexiCmsConfig` (`src/lib/flexi/types.ts`) y en `flexicms.config.ts` (`defaultDepth: 2`).
- `maxDepth` en `CollectionField` (`src/lib/flexi/types.ts`); limita la profundidad por campo con `min(remaining, maxDepth)` en `resolveLevel` (`src/lib/populate.ts`). `maxDepth: 0` → no puebla. Aplica también a globals (sus campos pasan por `populate`).
- La lógica de populate es compartida por las tres rutas (función `populate` en `src/lib/populate.ts`).

## Brechas frente al contrato

| # | Brecha | Requisito | Impacto |
|---|--------|-----------|---------|
| G1 | No existe la capa Local API | R10/R11/R12 | Bloqueado (fuera de este plan) |

## Enfoque de implementación (futuro)

### B1 — Local API (G1, bloqueado)

- `find`/`findByID`/`findGlobal` deberán reutilizar el mismo núcleo `populate` con `defaultDepth` + `maxDepth` por campo (ya compartidos por las rutas REST).
- Fichero objetivo: `src/lib/local-api.ts` (capa a crear).

## Orden sugerido

1. R1–R9 — completado.
2. R10–R12 — cuando exista la capa Local API.

## Riesgos

- Ninguno pendiente hasta la Local API; el núcleo `populate` ya está centralizado y cubierto por las tres rutas.