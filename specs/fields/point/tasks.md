# Tasks Point Field — FlexiCMS

Checklist de ejecución. Ver `plan.md` para el enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-09-18
- **Estado:** requiere el common (Fases 0–5) como prerrequisito.

## Fase 1 — Tipos y casting (requiere common Fase 1)

- [ ] `PointField` en la unión (`src/lib/flexi/types.ts`)
- [ ] `castValue('point', v)`: normaliza `{lon, lat}` → `[lng, lat]`
- [ ] BD: columna geo (decisión: `JSONB` postgres / `point` mongo)

## Fase 2 — Validación

- [ ] Helper `point(value)`: formato (2 números) y rangos (lat ±90, lng ±180)
- [ ] Server y cliente

## Fase 3 — UI

- [ ] `PointField.svelte` (dos inputs de número: lon/lat, con labels claros)

## Fase 4 — Queries geo (pendiente de capa de queries)

- [ ] `near`/`within` con geoIndex (mongo) o búsqueda por rango (postgres)

## Fase 5 — Verificación

- [ ] `GET /api/posts` devuelve `location` como `[lng, lat]`
- [ ] Guardar fuera de rango devuelve error
- [ ] Guardar `{lon, lat}` se normaliza a array