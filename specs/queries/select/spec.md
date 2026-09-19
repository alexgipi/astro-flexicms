# Spec Select — FlexiCMS

- **Referencia:** `docs/queries/select.mdx` (Payload)
- **Ámbito:** Proyección de campos (`select`), control de populate (`populate` / `defaultPopulate`) y `forceSelect`. Cubre REST API y futura Local API.
- **Última actualización:** 2026-09-09

## Requisitos

### REST API — `select` (proyección de campos)

Selecciona qué campos devolver en el resultado de una query, mediante proyección a nivel de BD (SELECT de columnas / Mongo projection).

- **R1** `select` en REST (`?select[field]=true`) — parseado en `parseQuery`/`parseSelect`.
- **R2** Modo include (`campo: true`) — solo se devuelven los campos marcados.
- **R3** Modo exclude (`campo: false`) — se devuelven todos menos los marcados.
- **R4** `select` vacío (`select: {}`) → solo `id` en el resultado.
- **R5** `id` siempre incluido aunque `select` lo excluya explícitamente.
- **R6** Aplica a list (`/api/{col}`), find-by-id (`/api/{col}/{id}`) y globals (`/api/globals/{slug}`).
- **R7** Proyección a nivel de BD (SELECT de columnas / Mongo projection), no post-filtrado en memoria.
- **R8** `select` anidado en `group` (`?select[group][number]=true`) y en `array` (subcampos) — **pendiente**, requiere los campos `group`/`array`.

### REST API — `populate` (override por consulta)

Define qué campos devolver en los documentos relacionados al poblar, sobreescribiendo `defaultPopulate` de la colección relacionada.

- **R9** `populate` en REST (`?populate[pages][text]=true`) — parseado en `parseQuery`/`parsePopulate`.
- **R10** Limita los campos de los documentos relacionados poblados.
- **R11** Sobreescribe `defaultPopulate` de la colección relacionada.

### REST API — `defaultPopulate` (config de colección)

Define, a nivel de configuración, qué campos seleccionar al poblar una colección desde otra (ej. `Pages` con `defaultPopulate: { slug: true }`).

- **R12** Propiedad `defaultPopulate` en `Collection` y en `Global`.
- **R13** Aplica al poblar relaciones sin `populate` explícito.
- **R14** Al usar uploads con `defaultPopulate`, incluir `filename: true` junto a `url` (si no, devuelve `url: null`) — **pendiente**, requiere el campo `upload`.

### REST API — `forceSelect` (requiere hooks)

Define, a nivel de configuración, qué campos deben seleccionarse siempre en la proyección, aunque la query los excluya, para que `beforeRead`/`afterRead` y el access control reciban el doc completo.

- **R15** Propiedad `forceSelect` en `Collection` — campos siempre incluidos en la proyección aunque `select` los excluya.
- **R16** Aplica a list, find-by-id y globals (REST y Local API).

> **Nota:** R15/R16 dependen de la capa de hooks (`beforeRead`/`afterRead`), que aún no existe.

### Local API (futuro — requiere la capa Local API)

- **R17** `select` en `find({ collection, select })` — reutilizando la lógica de `parseQuery` / proyección de BD.
- **R18** `select` en `findByID({ collection, id, select })` y globals.
- **R19** Modo include / exclude (mismo contrato que REST) y `id` siempre incluido.
- **R20** `select` vacío (`select: {}`) → solo `id` en el resultado.
- **R21** `populate` en `find({ collection, populate })` — override de `defaultPopulate` por consulta, limitando los campos poblados (mismo comportamiento que REST).
- **R22** `defaultPopulate` de la colección relacionada aplica igualmente al poblar desde Local API (misma resolución vía `getCollection`).

> **Nota:** R17–R22 dependen de que exista la capa de Local API. No se implementarán antes.

## Ejemplos de resultados esperados

### 1. `GET /api/posts?select[title]=true&select[rating]=true` — modo include

```json
{
  "totalDocs": 21,
  "limit": 10,
  "docs": [
    {
      "id": "d32e6833-505a-4880-b749-62b5fc69e6ff",
      "title": "Post de prueba #15",
      "rating": 5
    },
    "... resto de campos excluidos, id siempre presente ..."
  ]
}
```

### 2. `GET /api/posts?select[body]=false` — modo exclude

```json
{
  "docs": [
    {
      "id": "d32e6833-505a-4880-b749-62b5fc69e6ff",
      "title": "Post de prueba #15",
      "slug": "post-de-prueba-15",
      "published": true,
      "rating": 5,
      "createdAt": "...",
      "updatedAt": "...",
      "author": "..."
    },
    "... todos los campos excepto body ..."
  ]
}
```

### 3. `select` vacío → solo `id`

```json
{
  "docs": [
    { "id": "d32e6833-505a-4880-b749-62b5fc69e6ff" }
  ]
}
```

### 4. `GET /api/posts?populate[pages][slug]=true` — populate con campos limitados

```json
{
  "docs": [
    {
      "id": "d32e6833-505a-4880-b749-62b5fc69e6ff",
      "title": "Post de prueba #15",
      "author": {
        "id": "c972dcbf-c7ac-4dfa-ab2a-d8c6a64cb52f",
        "slug": "alice"
      }
    }
  ]
}
```

### 5. Config — `defaultPopulate` en la colección

```ts
// flexicms.config.ts
export const pages = {
  slug: 'pages',
  defaultPopulate: {
    slug: true,
  },
  fields: [
    { name: 'title', type: 'text' },
    { name: 'slug', type: 'slug', required: true },
  ],
}
```

- Al poblar una relación a `pages` sin `populate` explícito, solo se devuelven `id` y `slug`.

### 6. Local API (futura)

```ts
const posts = await flexicms.find({
  collection: 'posts',
  select: { title: true, rating: true },
})
// Result type: { id, title, rating }

const post = await flexicms.findByID({
  collection: 'posts',
  id: '1',
  select: {},
})
console.log(post) // { id: '1' }

const posts2 = await flexicms.find({
  collection: 'posts',
  populate: {
    pages: { text: true }, // override de defaultPopulate de "pages"
  },
})
```

## Criterios de aceptación (Definition of Done)

- [x] R1–R7: `select` REST (include/exclude/vacío/id forzado) en list, find-by-id y globals, con proyección de BD.
- [x] R9–R13: `populate` y `defaultPopulate` en REST (override y resolución por colección).
- [ ] R8: `select` anidado en `group`/`array` — require los campos `group`/`array`.
- [ ] R14: `upload` + `defaultPopulate` con `filename` — requiere el campo `upload`.
- [ ] R15–R16: `forceSelect` — requiere la capa de hooks (`beforeRead`/`afterRead`).
- [ ] R17–R22: solo cuando exista la capa de Local API.

## Fuera de alcance

- `group`/`array`/`upload` como tipos de campo (sus docs/specs se están creando; rigen R8 y R14).
- `forceSelect` sin capa de hooks.

## Desviaciones del contrato

- Sintaxis de entrada igual a `where`: bracket notation `select[title]=true` vía `qs` (ya disponible en `parse-where.ts`).
- Con relaciones: si `select` excluye un campo relación, no se poblará (`populate.ts` no procesará ese campo).
- La Local API y `forceSelect` quedan marcadas como futuras (prerrequisitos: capa Local API y capa de hooks).