# Tasks Depth — FlexiCMS

Checklist de ejecución. Ver `plan.md` para el enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-09-21
- **Estado: R1–R12 implementadas ✔** (R10/R11/R12 verificadas con la Local API)

## Fase 1 — `depth` en REST API (R1–R4)

- [x] `depth` en list (`/api/{col}?depth=N`) — `parseQuery` en `src/pages/api/[col].ts`
- [x] `depth` en find-by-id (`/api/{col}/{id}?depth=N`) — `src/pages/api/[col]/[id].ts`
- [x] `depth` en globals (`/api/globals/{slug}?depth=N`) — `src/pages/api/globals/[global].ts`
- [x] `depth=0` → relaciones como solo IDs (sin poblar) — `populate` devuelve `docs` tal cual si `depth <= 0` (`src/lib/populate.ts`)
- [x] Validación: entero `>= 0`; en otro caso responde 400
- [x] Límite duro `HARD_MAX_DEPTH = 8` (`src/lib/populate.ts`)

## Fase 2 — `defaultDepth` en configuración (R5/R6)

- [x] Propiedad `defaultDepth` en `FlexiCmsConfig` (usada como `flexicmsConfig.defaultDepth ?? 2`)
- [x] Aplica a list, find-by-id y globals cuando no se envía `depth`

### Archivos implicados

- `src/lib/flexi/types.ts` (`FlexiCmsConfig.defaultDepth`)
- `flexicms.config.ts` (`defaultDepth: 2`)
- `src/pages/api/[col].ts`, `src/pages/api/[col]/[id].ts`, `src/pages/api/globals/[global].ts`

## Fase 3 — `maxDepth` por campo (R7–R9)

- [x] Propiedad `maxDepth` en `CollectionField` (`src/lib/flexi/types.ts`)
- [x] Limita la profundidad de populate del campo aunque el `depth` del request sea mayor — `min(remaining, maxDepth)` en `src/lib/populate.ts`
- [x] `maxDepth: 0` → el campo no se puebla (queda como ID)
- [x] Aplica también en globals (los campos de globals pasan por `populate`)

## Fase 4 — Local API (R10/R11/R12) ✔

- [x] `find({ collection, depth })` / `findByID({ collection, depth })` con `depth` — `src/lib/local-api/operations.ts`
- [x] `findGlobal({ slug, depth })` con `depth`
- [x] Reutiliza el mismo núcleo `populate` (`src/lib/populate.ts`: defaultDepth + `maxDepth` por campo compartidos)

> Verificado en `test/local-api/local-api-test.int.spec.ts` (65/65): `depth:0` devuelve `author` como id crudo; `depth:1` devuelve el usuario poblado.

## Notas de verificación

- Página seed: `scripts/seed.mjs` permite probar `GET /api/posts?depth=0/1/2` con relaciones reales.
- Verificado: `depth=0` devuelve `author` como ID; `depth>=1` devuelve el usuario poblado.