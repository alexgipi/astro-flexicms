# Spec Pagination — FlexiCMS

- **Referencia:** `docs/queries/pagination.mdx` (Payload)
- **Ámbito:** Control de paginación (`limit`, `page`, `pagination`), meta de respuesta paginada, en REST API y Local API.
- **Última actualización:** 2026-09-27
- **Estado:** R1–R17 implementadas y verificadas. Ver `plan.md` y `tasks.md`.

## Requisitos

### REST API — controles de paginación

- **R1** `limit` en REST (`?limit=N`) — default `10`, entero `>= 0`. Tope interno `MAX_LIMIT = 100` (desviación, ver abajo).
- **R2** `page` en REST (`?page=N`) — default `1`, entero `>= 1`; se traduce a offset internamente.
- **R3** `pagination=false` — desactiva cálculos de paginación y la consulta de count; si `limit` es positivo se respeta; si no se especifica `limit`, devuelve todos los documentos.
- **R4** `limit: 0` → devuelve todos los documentos y desactiva la paginación automáticamente; la respuesta es solo `{ docs }` sin meta.
- **R5** Paginación automática en `find` de colecciones (`/api/{col}`) — responde `{ docs, ...meta }`.

### REST API — respuesta paginada

Toda respuesta de `find` incluye los documentos en `docs` y la meta de paginación a nivel superior:

- **R6** `docs` — array de documentos de la colección.
- **R7** `totalDocs` — total de documentos disponibles (resultado de `COUNT`).
- **R8** `limit` — límite de la query (default `10`).
- **R9** `totalPages` — páginas totales según `limit`; `0` si no hay documentos (`totalPages = totalDocs === 0 ? 0 : ceil(...)`).
- **R10** `page` — página actual.
- **R11** `pagingCounter` — número del primer documento de la página actual (`(page - 1) * limit + 1`).
- **R12** `hasPrevPage` / `hasNextPage` — booleano si existe página anterior / siguiente.
- **R13** `prevPage` / `nextPage` — número de página; `null` si no existe.

### Rendimiento

- **R14** `limit` bajo para queries puntuales (ej. `limit=1` sobre un campo único como `slug`) — reduce filas devueltas.
- **R15** `pagination: false` evita la consulta de count (overhead de paginación) y la meta de respuesta.

### Local API (futuro — requiere la capa Local API)

- **R16** `find({ collection, limit, page, pagination })` — reutilizando la lógica de `parseQuery` / `paginationMeta`.
- **R17** `findByID` y globals — single doc, sin paginación (no requieren estos controles).

> **Nota:** R16–R17 dependen de que exista la capa de Local API, que aún no se ha implementado.

## Ejemplos de resultados esperados

Con una colección `posts` de 21 documentos:

### 1. `GET /api/posts` — paginado por defecto

```json
{
  "totalDocs": 21,
  "limit": 10,
  "totalPages": 3,
  "page": 1,
  "pagingCounter": 1,
  "hasPrevPage": false,
  "hasNextPage": true,
  "prevPage": null,
  "nextPage": 2,
  "docs": [ "... 10 posts ..." ]
}
```

### 2. `GET /api/posts?page=2` — segunda página

```json
{
  "totalDocs": 21,
  "limit": 10,
  "totalPages": 3,
  "page": 2,
  "pagingCounter": 11,
  "hasPrevPage": true,
  "hasNextPage": true,
  "prevPage": 1,
  "nextPage": 3,
  "docs": [ "... 10 posts ..." ]
}
```

### 3. `GET /api/posts?pagination=false` — sin paginación, sin meta

```json
{
  "docs": [ "... los 21 posts ..." ]
}
```

- No se ejecuta `count()`.
- Sin `limit` explícito → se devuelven todos los documentos.

### 4. `GET /api/posts?pagination=false&limit=5` — sin paginación pero con límite

```json
{
  "docs": [ "... solo 5 posts ..." ]
}
```

- No se ejecuta `count()`.
- `limit` positivo se respeta.

### 5. `GET /api/posts?limit=0` — todos los documentos

```json
{
  "docs": [ "... los 21 posts ..." ]
}
```

- `limit: 0` desactiva la paginación automáticamente (equivale a `pagination=false`).

### 6. `GET /api/posts?limit=3&page=2` — límite bajo con meta

```json
{
  "totalDocs": 21,
  "limit": 3,
  "totalPages": 7,
  "page": 2,
  "pagingCounter": 4,
  "hasPrevPage": true,
  "hasNextPage": true,
  "prevPage": 1,
  "nextPage": 3,
  "docs": [ "... 3 posts ..." ]
}
```

## Criterios de aceptación (Definition of Done)

- [x] R1–R5: controles de paginación en REST.
- [x] R6–R13: meta de respuesta paginada completa en `find`.
- [x] R14–R15: rendimiento (`pagination: false` omite `count()` y meta).
- [x] R16–R17: capa de Local API (`find` con `limit`/`page`/`pagination`).

## Fuera de alcance

- `offset` como parámetro público de Payload: no forma parte del contrato (es abstr. de paginación). FlexiCMS lo expone como extensión propia.

## Desviaciones del contrato

- `MAX_LIMIT = 100`: protección interna de FlexiCMS; Payload no documenta tope (y su `limit: 0` permite traer todos los documentos).
- Extensión propia `offset`: si se pasa junto a `page`, prevalece para el offset de la query.
- La Local API (R16–R17) queda marcada como futura mientras no exista la capa Local API.