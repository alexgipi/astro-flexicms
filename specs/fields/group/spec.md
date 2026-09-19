# Spec Group Field — FlexiCMS

- **Referencia:** `docs/fields/group.md` (Payload)
- **Ámbito:** campo `group`: agrupa campos bajo una clave en el documento. Las opciones comunes viven en `../common/spec.md`; aquí solo las específicas del tipo.
- **Última actualización:** 2026-09-19
- **Prerrequisitos:** `specs/fields/common/spec.md` y la Fase UI de campos (renderizador recursivo `FieldRenderer`).

## Contexto

`group` anida `fields` bajo una clave (`name`) en el documento y en la UI (los muestra en un contenedor). A diferencia de `array`/`blocks` no repite filas: es un objeto de una profundidad. Ejemplo típico: `address: { city, zip, street }`.

## Requisitos

### R1 — Tipo

```ts
interface GroupField extends FieldBase {
	name: string;
	type: 'group';
}
```

- **R1.1** Valor: `object` cuyas claves son los `fields` del grupo.
- **R1.2** `fields: Field[]` es **requerido**.

### R2 — Opciones específicas

| Opción | Aplica a | Default | Descripción |
| --- | --- | --- | --- |
| `fields` \* | group | — | Campos del grupo (requerido). |
| `defaultValue` | group | — | Objeto por defecto. |

### R3 — Validación default

1. `required` → el grupo no es `undefined` (su valor se evaluará con sus campos anidados).
2. Cada campo del grupo valida con sus propias reglas (path `address.city`).

### R4 — Comportamiento common aplicado

- Persistencia: **JSONB** (postgres) / objeto (mongo) (**desviación**: Payload en SQL aplan los campos de grupo en columnas propias; FlexiCMS lo anida por simplicidad y acelerción).
- `defaultValue`, `condition` (debe poder referenciarse `data.address`), `hidden`, `access` → según common.
- `access.read === false` en un campo del grupo oculta solo ese campo (acceso jerárquico server-side ya implementado).

## Ejemplos

```ts
{
	name: 'address',
	type: 'group',
	fields: [
		{ name: 'street', type: 'text' },
		{ name: 'city', type: 'text', required: true },
		{ name: 'zip', type: 'text' },
	],
}
```

## Decisiones de UI

- El `group` **no es collapsible**: siempre abierto, sin flecha de despliegue. No existe `admin.collapse` (eliminado del contrato, 2026-09-19).
- El label exterior del `FieldWrapper` se oculta para `group`/`array`; el `GroupEditor` pinta el título propio dentro de su caja (más grande, ~1.05rem), evitando el label duplicado.

## Criterios de aceptación (Definition of Done)

- [x] `GroupField` en la unión con `fields` requerido.
- [x] Persistencia anidada (JSONB/objeto) y validación anidada por path.
- [x] Render anidado en `FieldRenderer` sin collapsible (siempre abierto, label único del `GroupEditor`).

## Desviaciones del contrato

- En postgres, Payload aplan los campos del grupo en columnas; FlexiCMS los guarda anidados (JSONB). Paridad conceptual en la API: la forma del payload es un objeto, igual que Payload.
- `condition` sobre campos del grupo usa el path del grupo (ej. `data.address.city`), frente a Payload que expone `siblingData` del grupo.