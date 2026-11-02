# Tasks Point Field — FlexiCMS

Checklist de ejecución. Ver `plan.md` para el enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-09-24
- **Estado:** fases 1–3 y 5 completas; fase 4 completada con `specs/queries/geo-operators` (Fase B).

## Fase 1 — Tipos y casting (requiere common Fase 1)

- [x] `PointField` en la unión (`src/lib/flexi/types.ts`)
- [x] `castValue('point', v)`: normaliza `{lon, lat}` → `[lng, lat]` (rechaza vacíos/forma inválida)
- [x] BD: columna `DOUBLE PRECISION[]` postgres; array BSON de 2 doubles mongo

## Fase 2 — Validación

- [x] `defaultValidateType` case `'point'`: formato (2 números) y rangos (lat ±90, lng ±180)
- [x] Server y cliente (misma función)

## Fase 3 — UI

- [x] `PointField.svelte` (dos inputs de número: lon/lat, con labels claros)
- [x] Branch `point` en `FieldRenderer.svelte` + draft `formatDraftValue`/`serializeDraftValue`
- [x] Demo: `location` en `flexicms.config.ts` (posts)

## Fase 4 — Queries geo (completada con `specs/queries/geo-operators`)

- [x] `near` / `within` / `intersects` con `2dsphere`/GeoJSON (mongo) o bbox+JS (postgres) — ver `specs/queries/geo-operators/{spec,plan,tasks}.md`

## Fase 5 — Verificación

- [x] `test/fields/oleada-point-check.int.spec.ts` (cast, rangos, round-trip draft, collectErrors)
- [x] Guardar fuera de rango devuelve error
- [x] Guardar `{lon, lat}` se normaliza a array