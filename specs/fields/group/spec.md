# Spec Group Field — FlexiCMS

- **Referencia:** `docs/fields/group.md` (Payload)
- **Ámbito:** campo `group`: puede crear una clave en el documento o ser solo una agrupación visual. Las opciones comunes viven en `../common/spec.md`; aquí solo las específicas del tipo.
- **Última actualización:** 2026-11-17
- **Prerrequisitos:** `specs/fields/common/spec.md` y la Fase UI de campos (renderizador recursivo `FieldRenderer`).

## Contexto

`group` siempre agrupa visualmente sus `fields` en el Admin, pero su efecto en los datos depende de `name`:

- Con `name`, es estructural y crea un objeto (p.ej. `address: { city, zip, street }`).
- Sin `name`, es presentacional y sus campos se aplanan en el objeto padre. Esto también aplica dentro de un grupo estructural.

## Requisitos

### R1 — Tipo

```ts
interface GroupField extends Omit<FieldBase, 'name'> {
	name?: string;
	type: 'group';
}
```

- **R1.1** Con `name`, el valor es un `object` cuyas claves son los `fields` del grupo.
- **R1.2** Sin `name`, el grupo no tiene valor propio; sus `fields` se guardan como hermanos en el objeto padre.
- **R1.3** `fields: Field[]` es **requerido**.

### R2 — Opciones específicas

| Opción | Aplica a | Default | Descripción |
| --- | --- | --- | --- |
| `fields` \* | group | — | Campos del grupo (requerido). |
| `name` | group | — | Si se define, crea un objeto anidado; si se omite, el grupo es solo presentacional. |
| `label` | group | — | Título opcional del grupo presentacional. |
| `defaultValue` | group con `name` | — | Objeto por defecto. |

### R3 — Validación default

1. Un `group` sin `name` no tiene valor propio que validar.
2. Un `group` con `name` y `required` debe tener valor; sus fields se validan recursivamente.
3. Los fields conservan paths completos: `address.city` para grupos estructurales, y `address.nestedField` para groups presentacionales dentro de `address`.

### R4 — Comportamiento common aplicado

- Con `name`, persiste como **JSONB** (postgres) / objeto (mongo) (**desviación**: Payload en SQL aplana los campos del grupo en columnas propias; FlexiCMS los anida por simplicidad).
- Sin `name`, cada field se persiste como hermano en el objeto padre; el grupo no añade una clave.
- `defaultValue` aplica al grupo estructural; `condition`, `hidden` y `access` siguen aplicando según common.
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

Group presentacional dentro de un grupo estructural:

```ts
{
	name: 'address',
	type: 'group',
	fields: [
		{ name: 'street', type: 'text' },
		{
			type: 'group',
			label: 'Datos adicionales',
			fields: [{ name: 'nestedField', type: 'text' }],
		},
	],
}
// Datos: { address: { street, nestedField } }
```

## Decisiones de UI

- El `group` **no es collapsible**: siempre abierto, sin flecha de despliegue. No existe `admin.collapse` (eliminado del contrato, 2026-09-19).
- El label exterior del `FieldWrapper` se oculta para `group`/`array`; `GroupEditor` pinta el título si está definido (en grupos estructurales usa `name` como fallback).
- `FieldRenderer` conserva su wrapper y clases en ambos modos; `GroupEditor` reutiliza el editor existente para dibujar los fields sin crear un objeto cuando falta `name`.

## Criterios de aceptación (Definition of Done)

- [x] `GroupField` en la unión con `fields` requerido y `name` opcional.
- [x] Persistencia estructural anidada y persistencia presentacional aplanada, con validación por paths completos.
- [x] Render anidado en `FieldRenderer` sin collapsible (siempre abierto, label único del `GroupEditor`).
- [x] Field access y hooks recorren los fields presentacionales en el contenedor padre.

## Desviaciones del contrato

- En postgres, Payload aplana los campos del grupo estructural en columnas; FlexiCMS los guarda anidados (JSONB). Los grupos presentacionales aplanan sus fields en el objeto padre, como Payload.
- `condition` sobre campos del grupo usa el path del grupo (ej. `data.address.city`), frente a Payload que expone `siblingData` del grupo.
