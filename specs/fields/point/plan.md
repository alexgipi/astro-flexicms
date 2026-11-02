# Plan Point Field — FlexiCMS

Análisis de la implementación actual frente al contrato (`spec.md`) y enfoque para completar las brechas.

- **Última actualización:** 2026-09-24
- **Estado:** implementado, incluida la capa de queries geo (G5 resuelta en `specs/queries/geo-operators`).

## Estado actual (implementado)

- `PointFieldType` en la unión (`src/lib/flexi/types.ts`).
- `castValue('point', v)` normaliza `[lng, lat]`/`{ lon, lat }` → `[lng, lat]` (rechaza vacíos/forma inválida).
- `defaultValidateType` case `'point'` (formato + rangos lat ±90, lng ±180) compartido server/cliente.
- Persistencia: postgres `DOUBLE PRECISION[]`; mongo GeoJSON `{type:'Point', coordinates:[lng,lat]}` con `2dsphere` (ver `../queries/geo-operators/plan.md`).
- Admin: `PointField.svelte` (dos inputs numericos), branch en `FieldRenderer`, draft `formatDraftValue`/`serializeDraftValue`.
- Queries geo: `near`/`within`/`intersects` implementados (mongo nativo; postgres capa API bbox+JS → `in`) e integrados en `find`/`count`/`updateMany`/`deleteMany`.
- Verificación automatizada: `test/fields/oleada-point-check.int.spec.ts` (+ `test/fields/geo-operators-test.int.spec.ts`).

## Brechas frente al contrato (resueltas)

| # | Brecha | Requisito | Resolución |
| --- | --- | --- | --- |
| G5 | Sin queries geo (`near`/`within`/`intersects`) | R4 | Implementadas en `specs/queries/geo-operators` (Fase B)**

## Enfoque de implementación (decidido)

- **G2/G3**: `castValue('point', v)` normaliza objeto→array (rechaza `''`/`null`, ver `Number('') === 0`); sin helper separado (la rama en `defaultValidateType` acepta array u objeto y valida rangos).
- **G4**: postgres `DOUBLE PRECISION[]` (round-trip `[lng, lat]` directo, sin touches en `toParam`); mongo GeoJSON + `2dsphere` (decisión de `../queries/geo-operators/spec.md` R5). `POINT`/`JSONB`/`geoIndex` descartados por ahora (JSONB habría requerido una heurística de binding con colisión con `number hasMany` de 2 elementos).
- **G5**: queries geo resueltas en `specs/queries/geo-operators/`: validación de operandos + traducción por adapter (mongo nativo; postgres bbox+JS → `in:[ids]`) integrada en `find`/`count`/`updateMany`/`deleteMany`.

## Orden sugerido

1. Tipos + casting + validación (completo).
2. Columna en adaptadores (completo).
3. Queries geo (completa, capa de queries).

## Riesgos

- El orden de índices confunde: documentar claramente `[lng, lat]` (índice 0 = longitud) en toda la implementación.
- Geografía correcta solo con validación previa a la BD (400 claro) — implementado vía `resolveGeoWhere`.