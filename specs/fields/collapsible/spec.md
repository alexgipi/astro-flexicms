# Spec Collapsible Field — FlexiCMS

- **Referencia:** `docs/fields/collapsible.md` (Payload)
- **Ámbito:** campo `collapsible`: envuelve campos en un contenedor plegable en el Admin. Las opciones comunes viven en `../common/spec.md`; aquí solo las específicas del tipo.
- **Última actualización:** 2026-09-22
- **Prerrequisitos:** `specs/fields/common/spec.md` y la Fase UI de campos.

## Contexto

`collapsible` es un campo **solo de presentación**: agrupa `fields` en un header plegable con `label`. No guarda valor ni cambia la estructura del documento.

## Requisitos

### R1 — Tipo

```ts
interface CollapsibleField extends FieldBase {
	type: 'collapsible';
	label: string; // requerido
	fields: Field[]; // requerido
}
```

- **R1.1** `label` (string, requerido) y `fields` requeridos. En Payload `label` acepta también función/componente React; en FlexiCMS las funciones/componentes están fuera de scope (common R9) → `label: string`.
- **R1.2** Sin `name` ni valor: transparente a datos.

### R2 — Opciones específicas

| Opción | Aplica a | Default | Descripción |
| --- | --- | --- | --- |
| `label` \* | collapsible | — | Encabezado del collapsible. |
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

## Criterios de aceptación (Definition of Done)

- [x] `CollapsibleField` en la unión.
- [x] Transparente a datos (paths normales; verificado con `flattenContainerFields`).
- [x] Collapsible con `label` y `admin.initCollapsed` en la vista de edición (SSR).

## Desviaciones del contrato

- Ninguna estructural.