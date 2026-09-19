# Spec Relationship Field — FlexiCMS

- **Referencia:** `docs/fields/relationship.md` (Payload)
- **Ámbito:** campo `relationship`: guarda la referencia (ID) a uno o varios documentos de otras colecciones, con populate por `depth`. Incluye relación polimórfica (`relationTo` array) y multi-valor (`hasMany`).
- **Última actualización:** 2026-09-18
- **Prerrequisitos:** `specs/fields/common/spec.md` y `specs/queries/depth/spec.md` (populate por profundidad).

## Contexto

`relationship` es el campo de unión entre colecciones: en la BD guarda el ID (o array de IDs) del documento objetivo. Solo es un valor serializado (la subida de `join` para la relación inversa se documenta en `../join/`). El populate por `depth` ya existe en FlexiCMS (`src/lib/populate.ts`, spec `../queries/depth/`). En FlexiCMS hoy existe como tipo nativo `relation`; se renombra a `relationship`.

## Requisitos

### R1 — Tipo

```ts
interface RelationshipField extends FieldBase {
	name: string;
	type: 'relationship';
}
```

- **R1.1** `relationTo: string | string[]`. String único → relación simple. Array → **polimórfica**.
- **R1.2** `hasMany: boolean`. Único → almacena un ID. `hasMany: true` → array de IDs. Polimórfica + `hasMany` → cada ítem es `{ relationTo, value }`.
- **R1.3** Valor en la API: single = `string \| null`; simple+`hasMany` = `string[]`; polimórfica = `{ relationTo, value }` (o array con `hasMany`).
- **R1.4** `maxDepth`: `0` deja el ID crudo (sin populate); `> 0` populate hasta N niveles. Delegado a `../queries/depth/`.

### R2 — Opciones específicas

| Opción | Aplica a | Default | Descripción |
| --- | --- | --- | --- |
| `relationTo` \* | relationship | — | Colección(es) destino; requerido. |
| `hasMany` | relationship | `false` | Multi-valor. |
| `maxDepth` | relationship | `0` | Profundidad máxima de populate. |
| `filterOptions` | relationship | — | Función `({ id, data, siblingData, operation, req, path }) => Where \| true` que restringe candidatos en el picker. |
| `sortOptions` | relationship | — | Orden de los candidatos en el picker (función o `Where`). |
| `admin.isSortable` | relationship | `true` | Reordenar ítems en `hasMany`. |

_\* Obligatorio._

- `minDepth` se ignora (deprecated en Payload).

### R3 — Validación default

1. `relationTo` referenciado en `validateConfig` debe existir entre las colecciones.
2. Cada valor debe ser un ID string válido (UUID de FlexiCMS).
3. Polimórfica: `{ relationTo, value }` con `relationTo` ∈ `relationTo` array.
4. `access`/`filterOptions` del destino: el populate solo devuelve doc si el usuario tiene `read` (ver `../access-control/`).

### R4 — Comportamiento common y del motor de queries

- `index` → índice sobre el ID (BD).
- `unique` → no más de un doc por valor (vigilar con `hasMany`).
- Persistencia BD: `TEXT` (ID simple) o `TEXT[]` (`hasMany` simple); polimórfica → `JSONB` (cuando exista); mongo guarda el valor tal cual.
- Populate: `populate.ts` ya filtra `type === 'relationship'` y resuelve `depth` y `select`/`limit`.

## Ejemplos

### Simple

```ts
{ name: 'author', type: 'relationship', relationTo: 'users', maxDepth: 1 }
```

### Polimórfica

```ts
{
	name: 'featuredMedia',
	type: 'relationship',
	relationTo: ['posts', 'images'],
}
```

### HasMany

```ts
{ name: 'relatedPosts', type: 'relationship', relationTo: 'posts', hasMany: true, maxDepth: 1 }
```

### Polimórfica + hasMany + filterOptions

```ts
{
	name: 'links',
	type: 'relationship',
	relationTo: ['posts', 'pages'],
	hasMany: true,
	filterOptions: ({ siblingData }) => ({ status: { equals: 'published' } }),
}
```

## Criterios de aceptación (Definition of Done)

- [ ] `RelationshipField` en la unión; renombrado `relation → relationship` aplicado (common Fase 0).
- [ ] Simple, polimórfica y `hasMany` tipados y casteados (payload de API correcto).
- [ ] `validateConfig`: `relationTo` requerido y existente; `maxDepth >= 0`; no mixturas con otras props.
- [ ] Populate por `depth` con el motor existente.
- [ ] Picker en el Admin con `filterOptions`/`sortOptions` (UI).

## Desviaciones del contrato

- No hay check de existencia del destino en `create` por defecto (Payload tampoco lo fuerza salvo config); queda documentado.
- `admin.isRelatedCollection`/`backLink` (UI de listado relacionado) fuera de scope por ahora.