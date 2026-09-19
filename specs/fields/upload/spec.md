# Spec Upload Field — FlexiCMS

- **Referencia:** `docs/fields/upload.md` (Payload)
- **Ámbito:** campo `upload`: referencia al documento de una colección `upload` (archivo). Almacena el ID del archivo y permite populate. En FlexiCMS es un tipo nativo.
- **Última actualización:** 2026-09-18
- **Prerrequisitos:** `specs/fields/common/spec.md`, `specs/fields/relationship/spec.md` (referencia) y `specs/collections/upload.md` (colección de archivos) — coordinarse con la infrastructure de archivos (storage).

## Contexto

En Payload, `upload` es una relación especial a una colección configurada con `upload: true`: guarda el ID del archivo y, en la BD, garantiza que el destino sea una colección upload. En FlexiCMS hoy existe como tipo nativo `image` (mapeado a `TEXT`); se renombra a `upload` y se acopla a la futura capa de archivos (subida real pendiente, common R8).

## Requisitos

### R1 — Tipo

```ts
interface UploadField extends FieldBase {
	name: string;
	type: 'upload';
}
```

- **R1.1** `relationTo: string` — la colección upload destino. **Solo single** (no array).
- **R1.2** Almacena el ID del archivo (`string`); en la API se expone `string \| null` (o el doc populated si `depth > 0`).

### R2 — Opciones específicas

| Opción | Aplica a | Default | Descripción |
| --- | --- | --- | --- |
| `relationTo` \* | upload | — | Colección upload destino; requerida. |
| `filterOptions` | upload | — | Igual que `relationship` (restringe archivos elegibles). |
| `maxDepth` | upload | `0` | Populate del documento de archivo. |
| `access` (array) | upload | — | Lista de colecciones con acceso al archivo (lock down del archivo a solo estas). |

_\* Obligatorio._

### R3 — Validación default

1. `relationTo` debe apuntar a una colección configurada como `upload`.
2. El valor debe ser un ID string válido (UUID).
3. `filterOptions` restringe candidatos (evaluado por el picker server-side).

### R4 — Comportamiento common aplicado

- `index` → índice sobre el ID. `unique` → un archivo por campo.
- Populate por `depth` igual que `relationship` (reutiliza `populate.ts`).
- **Storage pendiente:** la subida real de archivos (endpoint de upload, `files.filename`, tamaños) es infraestructura de colección upload (R8). Esta spec no la implementa.

## Ejemplos

### Básico

```ts
{ name: 'heroImage', type: 'upload', relationTo: 'media', maxDepth: 1 }
```

### Con filterOptions

```ts
{
	name: 'ogImage',
	type: 'upload',
	relationTo: 'images',
	filterOptions: () => ({ mimeType: { contains: 'image/' } }),
}
```

## Criterios de aceptación (Definition of Done)

- [ ] `UploadField` en la unión; renombrado `image → upload` aplicado (common Fase 0).
- [ ] Casting/persistencia igual que `relationship` simple (`TEXT`/`string`).
- [ ] `validateConfig`: `relationTo` requerido y a colección upload (cuando exista el flag de colección upload).
- [ ] Pick de archivo en el Admin (depende de storage).

## Desviaciones del contrato

- En Payload, `upload` no es un `type` de campo (es una relación con una colección upload). FlexiCMS lo mantiene como tipo nativo para simplificar la UI y el tipado (ver common R1.3).
- `access` como array de colecciones (lock down) se documenta pero depende de la capa de archivos/storage.