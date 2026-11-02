# Spec Slug Field — FlexiCMS

- **Referencia:** `docs/fields/text.md` → sección "Slug Field" (Payload); `src/lib/slug.ts` (implementación nativa)
- **Ámbito:** campo `slug`: string URL-friendly autogenerado desde otro campo, con flag de bloqueo/regeneración. En FlexiCMS es un **tipo nativo** (Payload: helper `slugField()`).
- **Última actualización:** 2026-10-12
- **Prerrequisitos:** `specs/fields/common/spec.md`.

## Contexto

`slug` es un `text` con generación automática: al guardar, se regenera desde el campo `useAsSlug` (p.ej. `title`) salvo que el flag `{name}_generateSlug` esté desactivado. En la UI, Payload muestra un checkbox para bloquear el valor y un botón de regenerar; FlexiCMS ya implementa la autogeneración server-side y el flag oculto.

## Requisitos

### R1 — Tipo

```ts
interface SlugFieldType extends FieldBase {
	name: string;
	type: 'slug';
	/** Flag autogenerado (tipo checkbox, hidden): `{name}_generateSlug`. */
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
| `checkboxName` | slug | `{name}_generateSlug` | Nombre del flag boolean. |
| `disableUnique` | slug | `false` | No crear índice `unique` (para unique compuesto). |
| `required` | slug | `true` | Ver R3. |
| `index` / `unique` | slug | — | Índices de BD (comportamiento common). |
| `admin.position` | slug | — | Posición en el Admin (común). |

### R3 — Semántica del flag `{name}_generateSlug`

- `true` (por defecto): al guardar, `data[slug] = slugify(data[useAsSlug] ?? prev)`.
- `false`: el slug es manual; se respeta el valor enviado o el almacenado.
- Flag ausente en el body de un PATCH → se conserva un `false` explícitamente persistido; si el flag previo es `true`, `null` o falta (registro legacy), se usa el default `true`.
- En create, el checkbox inicia activo. En edit, el Admin refleja el valor persistido: solo `false` lo desactiva; un flag `null`/ausente de documentos legacy usa el default `true`.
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
- El flag `{name}_generateSlug` es **hidden**, se inyecta con `defaultValue: true` (`injectSlugFields`) y se persiste, aunque no se exponga en respuestas API ordinarias.

### R6 — UI (Admin)

- Input de texto; en `readonly` mientras el flag de autogeneración está activo, editable al desactivarlo.
- Checkbox “Autogenerar desde el campo fuente”, que conmuta el flag.
- Botón **Regenerar**: recalcula el slug en el cliente desde el campo fuente usando el `slugify` del campo. Funciona con la autogeneración activa o desactivada (Payload solo lo ofrece al bloquear; aquí es siempre útil para recuperar el valor canónico).
- El `slugify` configurado viaja al cliente serializado (`fn.toString()`) y se rehidrata con `rehydrateFieldFunction`, de modo que la regeneración del cliente usa **la misma** función que el servidor.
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
	checkboxName: 'localeSlug_generate',
}
```

## Criterios de aceptación (Definition of Done)

- [x] `SlugFieldType` en la unión con `useAsSlug`/`slugify`/`checkboxName`/`disableUnique`.
- [x] `injectSlugFields` inyecta `{name}_generateSlug` (checkbox hidden) si no está declarado, respetando `checkboxName`.
- [x] `applySlugAutogenerate` correcto en POST y PATCH (con `existing`).
- [x] `validateConfig`: `useAsSlug` existe y es de tipo string; `checkboxName` válido y sin colisión; `useAsSlug`/`slugify` solo con `type: 'slug'`.
- [x] `disableUnique` sin índice `unique` ni hint en el Admin; la sincronización elimina índices únicos simples legados (`test/versions/versions-adapter.int.spec.ts`).
- [x] UI: input + checkbox de bloqueo + botón Regenerar, con el `slugify` del campo.
- [x] Edit refleja el flag oculto persistido (`false` permanece manual; true/null/ausente activa autogeneración).

## Desviaciones del contrato

- Tipo **nativo** vs. helper `slugField()` de Payload (compactibilidad de config del usuario).
- `slugify` recibe `data` (y futuro `req`); Payload firma idéntica salvo el request (aún no expuesto).
- Payload `checkboxName` default `generateSlug`; FlexiCMS usa `{name}_generateSlug` para soportar múltiples slugs por colección (documentado en `slug.ts`).
