# Spec Slug Field — FlexiCMS

- **Referencia:** `docs/fields/text.md` → sección "Slug Field" (Payload); `src/lib/slug.ts` (implementación nativa)
- **Ámbito:** campo `slug`: string URL-friendly autogenerado desde otro campo, con flag de bloqueo/regeneración. En FlexiCMS es un **tipo nativo** (Payload: helper `slugField()`).
- **Última actualización:** 2026-10-12
- **Prerrequisitos:** `specs/fields/common/spec.md`.

## Contexto

`slug` es un `text` con generación explícita: sólo se regenera desde el campo `useAsSlug` (p.ej. `title`) al pulsar **Generate**. El flag `{name}_locked` bloquea el valor (solo lectura); no hay escritura en vivo ni regeneración al guardar. En la UI, Payload muestra lock/unlock + regenerate; FlexiCMS implementa el flag oculto y los botones.

## Requisitos

### R1 — Tipo

```ts
interface SlugFieldType extends FieldBase {
	name: string;
	type: 'slug';
	/** Flag de bloqueo (boolean, hidden): `{name}_locked`. */
}
```

- **R1.1** Almacena un string; en la API se expone como `string`.
- **R1.2** Nomenclatura: en Payload es `slugField({...})`; en FlexiCMS es un tipo (`{ name, type: 'slug', ... }`). No es un helper.

### R2 — Opciones específicas

| Opción | Aplica a | Default | Descripción |
| --- | --- | --- | --- |
| `name` | slug | `slug` | Nombre del campo (igual que cualquier data field; requerido en FlexiCMS). |
| `useAsSlug` | slug | `title` | Nombre del campo top-level del que se genera. |
| `slugify` | slug | `defaultSlugify` | Función `({ valueToSlugify, data, req }) => string`; `req` es opcional hasta que la capa de operaciones lo exponga en todos los puntos de llamada. |
| `lockName` | slug | `{name}_locked` | Nombre del flag boolean de bloqueo. `checkboxName` se conserva como alias deprecated. |
| `disableUnique` | slug | `false` | No crear índice `unique` (para unique compuesto). |
| `required` | slug | `true` | Ver R3. |
| `index` / `unique` | slug | — | Índices de BD (comportamiento common). |
| `admin.position` | slug | — | Posición en el Admin (común). |

### R3 — Semántica del flag `{name}_locked`

- `true`: el input es de solo lectura y el botón visible es **Unlock**.
- `false` (default): el input es editable y se muestran **Generate** y **Lock**.
- Cambiar `useAsSlug`, guardar o autosalvar nunca modifica automáticamente el slug.
- Sólo la acción explícita **Generate** calcula el slug en el Admin; el valor generado se guarda como cualquier otra edición.
- Flag ausente en PATCH → conserva el valor persistido; los documentos legacy con `{name}_generateSlug` preservan su estado visual al migrarse.
- El flag es una columna oculta persistida. No se expone en respuestas API ordinarias; el Admin lee su estado del documento raw server-side antes de que populate elimine fields hidden.

### R4 — Validación default

1. `required` → el slug no puede quedar vacío.
2. `unique` (a menos `disableUnique`) → índice único de BD; el choque se reporta como error legible (`respondDbError`).
3. Sin dedupe automático (parity Payload: el constraint de BD es el guard).

### R4bis — `disableUnique`

`disableUnique: true` anula el `unique` **efectivo** del campo:

- `effectiveUnique(field)` devuelve `false`; `withEffectiveUnique(field)` devuelve la copia con `unique: false`.
- Sin índice `unique` en la BD (`schemaFields` en `src/lib/collections.ts`).
- Al sincronizar el schema, se elimina también el índice único simple legado que se hubiera creado cuando el campo sí era único.
- Sin hint de unicidad en el Admin (`toClientField` no expone `unique`).

Motivo: los slugs no siempre son únicos por sí solos (composite keys, slugs por locale, tablas de relación).

### R5 — Comportamiento common aplicado

- `index`/`unique`/`required` → columnas/índices (común), sujetos a `disableUnique` (R4bis).
- `condition`/`hidden`/`access` → según common, sobre el campo slug.
- El flag `{name}_locked` es **hidden**, se inyecta con `defaultValue: false` (`injectSlugFields`) y se persiste, aunque no se exponga en respuestas API ordinarias.

### R6 — UI (Admin)

- Input de texto; en `readonly` mientras el campo está bloqueado (`locked`), editable al desbloquearlo.
- Botón **Unlock** (cuando está bloqueado) y **Lock** + **Regenerate** (cuando está desbloqueado); sin checkbox.
- Botón **Regenerate**: recalcula el slug en el cliente desde el campo fuente usando el `slugify` del campo.
- El `slugify` configurado viaja al cliente serializado (`fn.toString()`) y se rehidrata con `rehydrateFieldFunction`; solo el botón del Admin lo ejecuta.
- El botón se conecta siempre que el campo tenga `onRegenerate` (`FieldRenderer` lo propaga desde `DocForm`).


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

### Con unique deshabilitado

```ts
{
	name: 'localeSlug',
	type: 'slug',
	useAsSlug: 'title',
	unique: true,
	disableUnique: true, // la unicidad la garantiza el índice compuesto
	lockName: 'localeSlug_locked',
}
```

## Criterios de aceptación (Definition of Done)

- [x] `SlugFieldType` en la unión con `useAsSlug`/`slugify`/`lockName`/`disableUnique`.
- [x] `injectSlugFields` inyecta `{name}_locked` (hidden, default false) si no está declarado.
- [x] POST/PATCH preservan estado de bloqueo y nunca regeneran el slug automáticamente.
- [x] `validateConfig`: `useAsSlug` existe y es de tipo string; `lockName` válido y sin colisión; `useAsSlug`/`slugify` solo con `type: 'slug'`.
- [x] `disableUnique` sin índice `unique` ni hint en el Admin; la sincronización elimina índices únicos simples legados (`test/versions/versions-adapter.int.spec.ts`).
- [x] UI: input + Lock/Unlock + botón Generate, con el `slugify` del campo; escribir en fuente no altera el slug.
- [x] Edit refleja el flag oculto persistido y documentos legacy conservan su estado visual.

## Desviaciones del contrato

- Tipo **nativo** vs. helper `slugField()` de Payload (compactibilidad de config del usuario).
- `slugify` recibe `data` (y futuro `req`); Payload firma idéntica salvo el request (aún no expuesto).
- `checkboxName` de Payload queda como alias deprecated en FlexiCMS; el flag predeterminado es `{name}_locked`.
