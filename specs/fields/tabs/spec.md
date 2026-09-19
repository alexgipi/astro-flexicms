# Spec Tabs Field — FlexiCMS

- **Referencia:** `docs/fields/tabs.md` (Payload)
- **Ámbito:** campo `tabs`: organiza campos en pestañas en el Admin. Las opciones comunes viven en `../common/spec.md`; aquí solo las específicas del tipo.
- **Última actualización:** 2026-09-18
- **Prerrequisitos:** `specs/fields/common/spec.md` y la Fase UI de campos.

## Contexto

`tabs` es un campo **solo de presentación** (no guarda valor propio): agrupa `fields` en pestañas. Si una pestaña tiene `name`, sus campos se guardan bajo esa clave; si no, se guardan al nivel del padre.

## Requisitos

### R1 — Tipo

```ts
interface TabsField extends FieldBase {
	name?: string; // opcional: contenedor de valor
	type: 'tabs';
	tabs: { label: string; name?: string; fields: Field[] }[];
}
```

- **R1.1** `tabs: Tab[]` es **requerido**.
- **R1.2** No guarda ningún valor propio: el "valor" de `tabs` es el de sus campos (con o sin contenedor por tab).
- **R1.3** `name` en la tab → los campos de esa tab se guardan bajo ese `name` (objeto); sin `name` → se guardan planos en el padre.

### R2 — Opciones específicas

| Opción | Aplica a | Default | Descripción |
| --- | --- | --- | --- |
| `tabs` \* | tabs | — | `{ label, name?, fields }[]` (requerido). |
| `label` | tabs | — | Label del campo (para el contenedor, si aplica). |
| `admin` | tabs | — | Solo opciones comunes (`description`, `condition`...); no aplica width en la pestaña. |

### R3 — Validación default

1. Los campos de cada tab validan según sus reglas; con `name`, el path estará bajo el contenedor (`seo.title`).

### R4 — Comportamiento common aplicado

- `condition` → muestra/oculta el conjunto de pestañas.
- Persistencia: los campos se guardan según la `name` de cada tab (o planos); el contenedor con `name` usa JSONB/objeto cuando hay objeto anidado.

## Ejemplos

```ts
{
	name: 'content',
	type: 'tabs',
	tabs: [
		{
			label: 'General',
			fields: [{ name: 'title', type: 'text', required: true }],
		},
		{
			label: 'SEO',
			name: 'seo',
			fields: [
				{ name: 'title', type: 'text' },
				{ name: 'description', type: 'textarea' },
			],
		},
	],
}
```

## Criterios de aceptación (Definition of Done)

- [ ] `TabsField` en la unión (tabs requeridas).
- [ ] Sin valor propio: el documento contiene los campos (con/sin contenedor).
- [ ] UI con pestañas en la vista de edición.

## Desviaciones del contrato

- Ninguna estructural; la tab con `name` se trata internamente como un `group` (mismo path y persistencia), solo que la UI son pestañas.