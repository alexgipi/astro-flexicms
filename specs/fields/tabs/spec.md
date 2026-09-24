# Spec Tabs Field — FlexiCMS

- **Referencia:** `docs/fields/tabs.md` (Payload)
- **Ámbito:** campo `tabs`: organiza campos en pestañas en el Admin. Las opciones comunes viven en `../common/spec.md`; aquí solo las específicas del tipo.
- **Última actualización:** 2026-09-22
- **Prerrequisitos:** `specs/fields/common/spec.md` y la Fase UI de campos.

## Contexto

`tabs` es un campo **solo de presentación** (no guarda valor propio): agrupa `fields` en pestañas. Si una pestaña tiene `name`, sus campos se guardan bajo esa clave; si no, se guardan al nivel del padre.

## Requisitos

### R1 — Tipo

```ts
interface TabsField extends FieldBase {
	type: 'tabs'; // sin `name` a nivel del campo (parity Payload)
	tabs: { label?: string; name?: string; description?: string; fields: Field[] }[];
}
```

- **R1.1** `tabs: Tab[]` es **requerido**.
- **R1.2** No guarda ningún valor propio: el "valor" de `tabs` es el de sus campos (con o sin contenedor por tab).
- **R1.3** Cada tab requiere `label` **o** `name` (default de label: `name` convertido a palabras). Con `name`, los campos de esa pestaña se guardan bajo ese `name` (objeto, igual que un `group`); sin `name` → planos en el padre.
- **R1.4** El propio campo `tabs` no tiene `name` (desviación de la v1 de esta spec, alineada con Payload).

### R2 — Opciones específicas

| Opción | Aplica a | Default | Descripción |
| --- | --- | --- | --- |
| `tabs` \* | tabs | — | `{ label?, name?, description?, fields }[]` (requerido). |
| `admin` | tabs | — | Solo opciones comunes (`description`, `condition`...); no aplica width en la pestaña. |
| `label` | tab | — | Etiqueta de la pestaña (requerido si no hay `name`; default: name → words). |
| `name` | tab | — | Contenedor de valor: los campos de la tab se guardan bajo esta clave (igual que `group`). |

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

- [x] `TabsField` en la unión (tabs requeridas).
- [x] Sin valor propio: el documento contiene los campos (con/sin contenedor).
- [x] UI con pestañas en la vista de edición (SSR).

## Desviaciones del contrato

- Ninguna estructural; la tab con `name` se trata internamente como un `group` (mismo path y persistencia), solo que la UI son pestañas.