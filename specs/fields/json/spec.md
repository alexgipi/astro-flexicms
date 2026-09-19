# Spec JSON Field — FlexiCMS

- **Referencia:** `docs/fields/json.md` (Payload)
- **Ámbito:** campo `json`: guarda un valor JSON arbitrario (objeto, array, string, número, booleano, null). Las opciones comunes viven en `../common/spec.md`; aquí solo las específicas del tipo y sus ejemplos.
- **Última actualización:** 2026-09-18
- **Prerrequisitos:** `specs/fields/common/spec.md`.

## Contexto

`json` es el campo más libre: cualquier JSON válido. En la API se expone como el valor JSON tal cual; en BD postgres como `JSONB` y en mongo como documento anidado. No tiene opciones específicas más allá de las comunes.

## Requisitos

### R1 — Tipo

```ts
interface JsonField extends FieldBase {
	name: string;
	type: 'json';
}
```

- **R1.1** Almacena cualquier valor JSON; en la API se expone tal cual (`object | array | string | number | boolean | null`).

### R2 — Opciones específicas

Ninguna (solo las comunes). El editor del Admin renderiza un editor JSON (validateJSON) libre de config.

### R3 — Validación default

1. `required` → el valor no puede ser `undefined`/`null`.
2. El valor debe ser JSON serializable (se valida el round-trip `JSON.parse(JSON.stringify(v))`).

### R4 — Comportamiento common aplicado

- `defaultValue` (estático o función) → cualquier valor JSON.
- `condition`, `hidden`, `access` → según common.
- `index`/`unique` → índices sobre la columna JSON (parcial en postgres si procede; `unique` sobre JSONB requiere decisión).

## Ejemplos

### Básico

```ts
{ name: 'metadata', type: 'json', defaultValue: {} }
```

### Con validate custom

```ts
{
	name: 'seo',
	type: 'json',
	validate: (value) =>
		typeof value === 'object' && value !== null ? true : 'Debe ser un objeto',
}
```

## Criterios de aceptación (Definition of Done)

- [x] `JsonField` en la unión.
- [x] BD postgres `JSONB` / mongo documento; casting preserva el valor JSON.
- [x] Validación de serializable en server y cliente.
- [x] Editor JSON en la vista de edición.

## Desviaciones del contrato

- `index`/`unique` sobre JSONB: se marca como decisión de BD (postgres no indexa blobs por defecto); documentar el soporte real al implementar.
- El Admin usa un textarea con validación JSON y prettify automático (al editar/seguimiento) en lugar de un editor visual completo. Verificado 2026-09-19.
- `maxDepth` (top-level del tipo) se eliminó de `JsonFieldType`: el spec no lo define; solo las comunes.