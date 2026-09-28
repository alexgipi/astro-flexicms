# Plan Depth — FlexiCMS

Análisis de la implementación actual frente al contrato (`spec.md`).

- **Última actualización:** 2026-09-27
- **Estado:** ejecutado — R1–R12 implementados y verificados (R10–R12 con la Local API).

## Estado actual (implementado: R1–R9)

- `depth` en list: `parseQuery` (`src/pages/api/[col].ts`), default `flexicmsConfig.defaultDepth ?? 2`, validación entero `>= 0` → 400.
- `depth` en find-by-id (`src/pages/api/[col]/[id].ts`) y globals (`src/pages/api/globals/[global].ts`), con la misma validación.
- `depth=0` → relaciones como solo IDs: `populate` devuelve `docs` tal cual si `depth <= 0` (`src/lib/populate.ts`).
- `HARD_MAX_DEPTH = 8` en `src/lib/populate.ts`.
- `defaultDepth` en `FlexiCmsConfig` (`src/lib/flexi/types.ts`) y en `flexicms.config.ts` (`defaultDepth: 2`).
- `maxDepth` en `CollectionField` (`src/lib/flexi/types.ts`); limita la profundidad por campo con `min(remaining, maxDepth)` en `resolveLevel` (`src/lib/populate.ts`). `maxDepth: 0` → no puebla. Aplica también a globals (sus campos pasan por `populate`).
- La lógica de populate es compartida por las tres rutas (función `populate` en `src/lib/populate.ts`).
- Local API (R10–R12): `find`/`findByID`/`findGlobal` aceptan `depth` y reutilizan el mismo núcleo `populate` (`src/lib/local-api/operations.ts`).

## Brechas frente al contrato

Sin brechas: R1–R12 implementados.

## Orden sugerido

R1–R9 (REST) y R10–R12 (Local API) — completado.

## Riesgos

- Ninguno pendiente: el núcleo `populate` está centralizado y compartido por REST y Local API.