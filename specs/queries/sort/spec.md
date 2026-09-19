# Spec Sort — FlexiCMS

- **Referencia:** `docs/queries/sort.mdx` (Payload)
- **Ámbito:** Ordenación de documentos por campo(s) en `find` (REST) y futura Local API.
- **Última actualización:** 2026-09-09

## Requisitos

### REST API — campo único

- **R1** `GET /api/{col}?sort=field` ordena por un campo top-level en orden **ascendente**.
- **R2** Prefijo `-` (`?sort=-field`) ordena en orden **descendente**.
- **R3** `sort=-` (sin campo) → **400** `{ "errors": [{ "message": "sort inválido" }] }`.
- **R4** Si no se envía `sort`, se ordena por `createdAt` **DESC** por defecto.
- **R5** El orden se aplica a nivel de BD (no post-filtrado en memoria).

### REST API — múltiples campos (implementado)

- **R6** Múltiples campos separados por coma: `?sort=priority,-createdAt` (ascendente por `priority`, empates resueltos por `createdAt` desc).
- **R7** `sort` como array vía query string builder: `?sort=priority&sort=-createdAt` (formato `qs-esm`, `stringify({ sort: ['priority', '-createdAt'] })`).

### Validación

- **R8** El campo ordenado debe existir entre los campos top-level almacenables de la colección. Campo inexistente o no almacenable → **400** (no 500 del adaptador). Campos virtuales quedan fuera por no existir en BD.

### Rendimiento

- **R9** La doc recomienda `index: true` en los campos que se ordenan (referencia `../database/indexes`). FlexiCMS debe permitir marcar `index: true` en `CollectionField` y crear el índice correspondiente.

### Local API (futuro — requiere la capa Local API)

- **R10** `find({ collection, sort: '-createdAt' })` — campo único, reutilizando la lógica de sort.
- **R11** `find({ collection, sort: ['priority', '-createdAt'] })` — array de campos (sintaxis Local API del doc).

> **Nota:** R10 y R11 dependen de que exista la capa de Local API (acceso programático a los mismos adaptadores), que aún no se ha implementado. No se implementarán antes.

## Ejemplos de resultados esperados

### 1. `GET /api/posts?sort=-createdAt` — descendente (default explícito)

```json
{
  "docs": [ "... 10 posts, el más reciente primero ..." ]
}
```

### 2. `GET /api/posts?sort=createdAt` — ascendente

```json
{
  "docs": [ "... 10 posts, el más antiguo primero ..." ]
}
```

### 3. `GET /api/posts?sort=-` — 400

```json
{ "errors": [{ "message": "sort inválido" }] }
```

### 4. `GET /api/posts?sort=priority,-createdAt` (R6, pendiente)

```json
{
  "docs": [ "... priority asc, y empate resuelto por createdAt desc ..." ]
}
```

### 5. Array vía query string builder (R7, pendiente)

```ts
import { stringify } from 'qs-esm'

const stringifiedQuery = stringify(
  { sort: ['priority', '-createdAt'] },
  { addQueryPrefix: true },
)
// -> ?sort=priority&sort=-createdAt
```

### 6. Local API (R10/R11, futuras)

```ts
const posts = await flexicms.find({
  collection: 'posts',
  sort: '-createdAt',
})

const posts = await flexicms.find({
  collection: 'posts',
  sort: ['priority', '-createdAt'],
})
```

## Criterios de aceptación (Definition of Done)

- [x] R1–R5 verificables contra adaptador real — postgres ✅; mongo sin instancia para verificación live (cambios compilados).
- [x] R6–R7 implementados en `parseQuery`, `ListOptions` y ambos adaptadores (verificado en postgres).
- [x] R8: sort sobre campo inexistente responde 400 con mensaje claro.
- [x] **R9**: `index: true` en un campo genera el índice en postgres (`posts_rating_idx`) y está documentado en `docs/database/indexes.mdx`. Índices compuestos y campos localizados de esa doc quedan fuera de alcance (no implementados).
- [ ] R10–R11 solo cuando exista la capa de Local API.

## Fuera de alcance

- Sort sobre campos anidados (`group`, `array`) o virtuales: requieren esos tipos de campo/doc/spec.
- `locale` / `fallback-locale` en sort: no hay soporte de localización.
- `join` en sort: no existe el tipo de campo `join`.

## Desviaciones del contrato

- Default `createdAt` DESC: alineado con Payload (createdAt desc por defecto).
- FlexiCMS no tiene campos virtuales ni `group`/`array` aún: R8 se limita a validar contra `knownColumns`.
- La Local API (R10/R11) queda marcada como futura mientras no exista la capa Local API.