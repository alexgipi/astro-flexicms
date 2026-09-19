# Spec Slug Field — FlexiCMS

- **Referencia:** `docs/fields/text.md` → sección "Slug Field" (Payload); `src/lib/slug.ts` (implementación nativa)
- **Ámbito:** campo `slug`: string URL-friendly autogenerado desde otro campo, con flag de bloqueo/regeneración. En FlexiCMS es un **tipo nativo** (Payload: helper `slugField()`).
- **Última actualización:** 2026-09-18
- **Prerrequisitos:** `specs/fields/common/spec.md`.

## Contexto

`slug` es un `text` con generación automática: al guardar, se regenera desde el campo `useAsSlug` (p.ej. `title`) salvo que el flag `{name}_generateSlug` esté desactivado. En la UI, Payload muestra un checkbox para bloquear el valor y un botón de regenerar; FlexiCMS ya implementa la autogeneración server-side y el flag oculto.

## Requisitos

### R1 — Tipo

```ts
interface SlugField extends FieldBase {
	name: string;
	type: 'slug';
	/** Flag autogenerado (tipo boolean, hidden): `{name}_generateSlug`. */
}
```

- **R1.1** Almacena un string; en la API se expone como `string`.
- **R1.2** Nomenclatura: en Payload es `slugField({...})`; en FlexiCMS es un tipo (`{ name, type: 'slug', ... }`). No es un helper.

### R2 — Opciones específicas

| Opción | Aplica a | Default | Descripción |
| --- | --- | --- | --- |
| `name` | slug | `slug` | Nombre del campo (igual que cualquier data field; requerido en FlexiCMS). |
| `useAsSlug` | slug | `title` | Nombre del campo top-level del que se genera. |
| `slugify` | slug | `defaultSlugify` | Función `({ valueToSlugify, data, req }) => string`; sin `req` hasta que la capa de operaciones exponga el request. |
| `checkboxName` | slug | `{name}_generateSlug` | Nombre del flag boolean. |
| `disableUnique` | slug | `false` | No crear índice `unique` (para unique compuesto). |
| `required` | slug | `true` | Ver R3. |
| `index` / `unique` | slug | — | Índices de BD (comportamiento common). |
| `admin.position` | slug | — | Posición en el Admin (común). |

### R3 — Semántica del flag `{name}_generateSlug`

- `true` (por defecto): al guardar, `data[slug] = slugify(data[useAsSlug] ?? prev)`.
- `false`: el slug es manual; se respeta el valor enviado o el almacenado.
- Flag ausente en el body de un PATCH → se hereda el estado previo (o `true` en create).

### R4 — Validación default

1. `required` → el slug no puede quedar vacío.
2. `unique` (a menos `disableUnique`) → índice único de BD; el choque se reporta como error legible (`respondDbError`).
3. Sin dedupe automático (parity Payload: el constraint de BD es el guard).

### R5 — Comportamiento common aplicado

- `index`/`unique`/`required` → columnas/índices (común).
- `condition`/`hidden`/`access` → según common, sobre el campo slug.
- El flag `{name}_generateSlug` es **hidden** y se inyecta automáticamente a la colección (`injectSlugFields`).

## Ejemplos

### Básico

```ts
{ name: 'slug', type: 'slug', useAsSlug: 'title', required: true, unique: true }
```

### Con slugify custom

```ts
{
	name: 'slug',
	type: 'slug',
	useAsSlug: 'name',
	slugify: ({ valueToSlugify }) => valueToSlugify.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
}
```

## Criterios de aceptación (Definition of Done)

- [ ] `SlugField` en la unión con `useAsSlug`/`slugify`/`checkboxName`/`disableUnique`.
- [ ] `injectSlugFields` inyecta `{name}_generateSlug` (boolean hidden) si no está declarado.
- [ ] `applySlugAutogenerate` correcto en POST y PATCH (con `existing`).
- [ ] `validateConfig`: `useAsSlug` existe en la colección.
- [ ] UI: input + checkbox lock/regenerar (pendiente de la Fase UI).

## Desviaciones del contrato

- Tipo **nativo** vs. helper `slugField()` de Payload (compactibilidad de config del usuario).
- `slugify` recibe `data` (y futuro `req`); Payload firma idéntica salvo el request (aún no expuesto).
- Payload `checkboxName` default `generateSlug`; FlexiCMS usa `{name}_generateSlug` para soportar múltiples slugs por colección (documentado en `slug.ts`).