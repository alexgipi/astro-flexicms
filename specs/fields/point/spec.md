# Spec Point Field — FlexiCMS

- **Referencia:** `docs/fields/point.md` (Payload)
- **Ámbito:** campo `point`: guarda una coordenada geográfica `[longitude, latitude]` (o `{ lon, lat }`). Las opciones comunes viven en `../common/spec.md`; aquí solo las específicas del tipo y sus ejemplos.
- **Última actualización:** 2026-09-24
- **Prerrequisitos:** `specs/fields/common/spec.md`.

## Contexto

`point` almacena un par de números que representan longitud y latitud. En la API se expone preferentemente como `[number, number]` (orden longitude-first, índice 0 = lon). Las queries geoespaciales (`near`, `within`, `intersects`) están implementadas (`specs/queries/geo-operators/`).

## Requisitos

### R1 — Tipo

```ts
interface PointField extends FieldBase {
	name: string;
	type: 'point';
}
```

- **R1.1** Acepta como input `[lng, lat]` (array) o `{ lon, lat }` (objeto); **se normaliza siempre a `[lng, lat]`** en el almacenamiento y la API.
- **R1.2** `Point`: `[number, number]`.

### R2 — Opciones específicas

| Opción | Aplica a | Default | Descripción |
| --- | --- | --- | --- |
| `required` | point | `false` | El valor debe estar presente. |
| `defaultValue` | point | — | `[lng, lat]` o `{ lon, lat }` (estático o función). |

- No hay más opciones específicas (el mapa interactivo del Admin está fuera de scope; ver common R9).

### R3 — Validación default

1. `required` → el valor no puede ser vacío.
2. Formato: array de 2 números (o `{ lon, lat }` válido).
3. Rangos: `lat` ∈ [-90, 90], `lng` ∈ [-180, 180].

### R4 — Comportamiento common aplicado

- `defaultValue` → se normaliza a `[lng, lat]`.
- `condition`, `hidden`, `access` → según common.
- `index`/`unique` → soporte geoIndex en mongo si procede; en postgres `DOUBLE PRECISION[]` (decisión implementada; ver Desviaciones).

## Ejemplos

### Básico

```ts
{ name: 'location', type: 'point' }
```

### Con default

```ts
{ name: 'office', type: 'point', defaultValue: { lon: -3.70379, lat: 40.41678 } }
```

## Criterios de aceptación (Definition of Done)

- [x] `PointField` en la unión.
- [x] Normalización entrada → `[lng, lat]` en casting.
- [x] Validación de formato y rangos en server y cliente.
- [x] Persistencia (columna `DOUBLE PRECISION[]` postgres / GeoJSON `{type:'Point'}` mongo con `2dsphere` — decisiones documentadas en Desviaciones).

## Desviaciones del contrato

- Sin mapa interactivo en el Admin (depende de componentes geo; fuera de scope): se usa un input de dos números (`[lng, lat]`).
- Las queries geo (`near`/`within`/`intersects`) están implementadas en `specs/queries/geo-operators/spec.md`.
- Persistencia postgres: `DOUBLE PRECISION[]` en lugar de `POINT`/`JSONB`. Elección por simplicidad y round-trip exacto `[lng, lat]` en API (sin colisiones de binding con `number hasMany`). Limitación: los operadores de comparación sobre el array (p.ej. `equals`) no tienen semántica geográfica en postgres; los operadores geo (`near`/`within`/`intersects`) se resuelven en la capa API con prefilter bbox (`geoCandidates`) + test JS y reescritura a `in` (+ orden por distancia vía `array_position`). Mongo guarda GeoJSON `{type:'Point', coordinates:[lng,lat]}` con índice `2dsphere` (decisión de `specs/queries/geo-operators/`); la API sigue exponiendo `[lng, lat]`.