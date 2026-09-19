# Spec Radio Field — FlexiCMS

- **Referencia:** `docs/fields/radio.md` (Payload)
- **Ámbito:** campo `radio`: una lista de opciones de las que el editor elige una. Las opciones comunes viven en `../common/spec.md`; aquí solo las específicas del tipo y sus ejemplos.
- **Última actualización:** 2026-09-18
- **Prerrequisitos:** `specs/fields/common/spec.md`.

## Contexto

`radio` guarda un string (el `value` de la opción elegida) y muestra la lista de `options` como radio buttons. A diferencia de `select`, la UI siempre muestra todas las opciones a la vista.

## Requisitos

### R1 — Tipo

```ts
interface RadioField extends FieldBase {
	name: string;
	type: 'radio';
}
```

- **R1.1** Almacena un string en la BD; en la API se expone como `string`.

### R2 — Opciones específicas

| Opción | Aplica a | Default | Descripción |
| --- | --- | --- | --- |
| `options` \* | radio | — | `{ label: string; value: string }[]`. Requerido. |
| `defaultValue` | radio | — | String; debe coincidir con un `value` de `options`. |
| `admin.layout` | radio | `horizontal` | `horizontal` \| `vertical`. |

_\* Obligatorio._

- Las opciones comunes (`required`, `validate`, `condition`, `index`/`unique`, `hidden`, `access`) aplican según common.

### R3 — Validación default

1. `required` → el valor no puede ser vacío.
2. `options` definidas → el valor debe estar entre los `values` de `options` si viene un valor.
3. `defaultValue` no puede ser un `value` inexistente en `options` (validación de config en `validateConfig`).

### R4 — Comportamiento common aplicado

- `defaultValue` → prefill del radio marcado al crear.
- `condition` → muestra/oculta el grupo.
- `index`/`unique` → índices de BD sobre el string.

## Ejemplos

### Básico

```ts
{
	name: 'tone',
	type: 'radio',
	options: [
		{ label: 'Positivo', value: 'positive' },
		{ label: 'Neutro', value: 'neutral' },
		{ label: 'Crítico', value: 'critical' },
	],
	admin: { layout: 'vertical' },
}
```

## Criterios de aceptación (Definition of Done)

- [x] `RadioField` en la unión con `options` requeridas.
- [x] Validación de valor dentro de `options` (server + cliente) y de config.
- [x] Radio buttons con `admin.layout` en la vista de edición.

## Desviaciones del contrato

- Ninguna estructural. `options` acepta también `string[]` abreviado como decisión FlexiCMS si se considera ergonómico (documentar en implementación). **No implementado**: `options` exige `{ label, value }` (2026-09-19).