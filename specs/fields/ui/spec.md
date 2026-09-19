# Spec UI Field — FlexiCMS

- **Referencia:** `docs/fields/ui.md` (Payload)
- **Ámbito:** campo `ui`: renderiza contenido arbitrario (componente o HTML) en el Admin **sin guardar ningún dato**. Las opciones comunes viven en `../common/spec.md`; aquí solo las específicas del tipo.
- **Última actualización:** 2026-09-18
- **Prerrequisitos:** `specs/fields/common/spec.md` y la Fase UI de campos.

## Contexto

`ui` es un nodo de presentación: no tiene `name` persistente ni valor en la API ni en la BD. En Payload se usa con `admin.components` (React) para renderizar widgets. En FlexiCMS, al estar los **custom components fuera de scope** (common R9), `ui` se limita a contenido de configuración estática (texto, HTML sanitizado) y sirve como ancla para futuros widgets propios del Admin.

## Requisitos

### R1 — Tipo

```ts
interface UIField extends FieldBase {
	type: 'ui';
}
```

- **R1.1** Sin `name` obligatorio; sin valor en BD ni API (se omite de la serialización).
- **R1.2** `admin` acepta solo opciones comunes de presentación (`description`, `style`, `className`).

### R2 — Opciones específicas

| Opción | Aplica a | Default | Descripción |
| --- | --- | --- | --- |
| `admin.description` | ui | — | Contenido del widget (texto/HTML sanitizado). |
| `label` | ui | — | Encabezado opcional. |

- `admin.components.*` (widgets React de Payload) queda **fuera de scope** (common R9).

### R3 — Validación default

1. Ninguna: el campo no participa en el documento.

### R4 — Comportamiento common aplicado

- No aplica `required`, `unique`, `index`, `defaultValue`, `validate`.
- `condition` → muestra/oculta el widget (aplica si hay admin común).
- Se excluye de `toClientField` (sin valor ni persistencia).

## Ejemplos

```ts
{
	type: 'ui',
	label: 'Ayuda',
	admin: { description: '<em>Completa esta sección antes de publicar.</em>' },
}
```

## Criterios de aceptación (Definition of Done)

- [ ] `UIField` en la unión; sin valor/persistencia.
- [ ] `UserConfig`/`validate` lo permiten en cualquier posición de `fields`.
- [ ] Render del widget (HTML sanitizado) en el Admin.

## Desviaciones del contrato

- Payload define `ui` alrededor de `admin.components`. FlexiCMS lo limita a contenido estático sanitizado mientras no exista un sistema de widgets del Admin (fuera de scope R9).