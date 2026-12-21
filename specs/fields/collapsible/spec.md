# Spec Collapsible Field — FlexiCMS

- **Referencia:** `docs/fields/collapsible.md` (Payload)
- **Ámbito:** campo `collapsible`: envuelve campos en un contenedor plegable en el Admin. Las opciones comunes viven en `../common/spec.md`; aquí solo las específicas del tipo.
- **Última actualización:** 2026-12-20
- **Prerrequisitos:** `specs/fields/common/spec.md` y la Fase UI de campos.

## Contexto

`collapsible` es un campo **solo de presentación**: agrupa `fields` en un header plegable con `label`. No guarda valor ni cambia la estructura del documento.

## Requisitos

### R1 — Tipo

```ts
type CollapsibleLabel = ConfiguredLabel | FieldLabelFunction;
type FieldLabelFunction = (args: {
  data: Record<string, unknown>;
  path: string;
}) => ConfiguredLabel;

interface CollapsibleField extends FieldBase {
  type: 'collapsible';
  label: CollapsibleLabel; // requerido
  fields: Field[]; // requerido
}
```

- **R1.1** `label` (requerido) admite `ConfiguredLabel` (string o mapa de idioma a string) o una función `({ data, path }) => ConfiguredLabel`, igual que en Payload (sin componentes React/imports, fuera de scope). `fields` es requerido.
- **R1.2** Sin `name` ni valor: transparente a datos.
- **R1.3** Label dinámico: `data` es **solo el contenido del collapsible** (objeto con los campos declarados dentro de él, aplanando contenedores transparentes y extrayéndolos del contenedor padre; nunca el documento completo) y `path` el path del contenedor (`''` en raíz, `seo`, `gallery.0`, …). El resultado puede ser string o mapa localizado (se resuelve con idioma activo/fallback del Admin). La función viaja serializada con `fn.toString()` y se rehidrata en el Admin (misma limitación que `condition`/`validate`: debe ser autocontenida); se evalúa en SSR con el contenido inicial y se recalcula en vivo al editar, con fallback seguro si lanza o devuelve vacío. El toast de errores usa el label dinámico (con el contenido del collapsible) para la cadena del collapsible.

### R2 — Opciones específicas

| Opción | Aplica a | Default | Descripción |
| --- | --- | --- | --- |
| `label` \* | collapsible | — | Encabezado del collapsible (estático o función `({ data, path }) => ConfiguredLabel`). |
| `fields` \* | collapsible | — | Campos dentro. |
| `admin.initCollapsed` | collapsible | `false` | Estado inicial plegado. |

### R3 — Validación default

1. No valida valores propios; los `fields` internos validan por sus reglas (paths del padre).

### R4 — Comportamiento common aplicado

- `condition` → muestra/oculta el collapsible completo.
- `hidden`/`access` → se aplican al conjunto.

## Ejemplos

```ts
{
	type: 'collapsible',
	label: 'Ajustes avanzados',
	admin: { initCollapsed: true },
	fields: [{ name: 'internalNote', type: 'textarea' }],
}
```

Label dinámico:

```ts
{
	type: 'collapsible',
	label: ({ data }) => data?.title || 'Untitled',
	fields: [
		{ name: 'title', type: 'text', required: true },
		{ name: 'someTextField', type: 'text', required: true },
	],
}
```

## Criterios de aceptación (Definition of Done)

- [x] `CollapsibleField` en la unión.
- [x] Transparente a datos (paths normales; verificado con `flattenContainerFields`).
- [x] Collapsible con `label` y `admin.initCollapsed` en la vista de edición (SSR).
- [x] `label` admite función `({ data, path }) => ConfiguredLabel` solo en `collapsible`: validación (`validateConfig`), serialización/rehidratación (`toClientField`/`FormFieldMeta.labelFunction`), resolución reactiva/localizada con fallback en `CollapsibleField.svelte` (con `data` limitado al contenido del collapsible vía `collapsibleContentData`) y label dinámico en `describeFieldErrors`. Tipado de `FieldLabelFunction` compatible con `({ data }) => data?.title || 'Untitled'` (`data: Record<string, any>`).
  - Evidencia: `test/core/unit/collapsible-label.unit.spec.ts`, `test/astro/ssr/collapsible-label-ssr.spec.ts`; `packages/core/src/flexi/{types,config-helpers,client-field,labels}.ts`, `packages/core/src/admin/{form-meta,field-errors}.ts`, `packages/astro/src/components/admin/CollapsibleField.svelte`.

## Desviaciones del contrato

- Componentes React de `label` (Payload) no aplican en FlexiCMS/Astro: se admite string, mapa localizado o función serializada. El fallback ante errores/vacío es el label estático o cadena vacía; no se muestran componentes custom para el header.