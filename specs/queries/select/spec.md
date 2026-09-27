# Spec Select — FlexiCMS

- **Referencia:** `docs/queries/select.mdx` (Payload)
- **Ámbito:** Proyección de campos (`select`), control de populate (`populate` / `defaultPopulate`) y `forceSelect`. Cubre REST API y Local API.
- **Última actualización:** 2026-09-27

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
- **R8** `select` anidado en `group`, `array` y `blocks` (`?select[address][city]=true`) — el include/exclude se decide por nivel y solo recorta los contenedores declarados.

### REST API — `populate` (override por consulta)

Define qué campos devolver en los documentos relacionados al poblar, sobreescribiendo `defaultPopulate` de la colección relacionada.

- **R9** `populate` en REST (`?populate[pages][text]=true`) — parseado en `parseQuery`/`parsePopulate`.
- **R10** Limita los campos de los documentos relacionados poblados.
- **R11** Sobreescribe `defaultPopulate` de la colección relacionada.

### REST API — `defaultPopulate` (config de colección)

Define, a nivel de configuración, qué campos seleccionar al poblar una colección desde otra (ej. `Pages` con `defaultPopulate: { slug: true }`).

- **R12** Propiedad `defaultPopulate` en `Collection` y en `Global`.
- **R13** Aplica al poblar relaciones sin `populate` explícito.
- **R14** Al poblar documentos de una colección `upload` (con `populate` o con el `defaultPopulate` de la relacionada), incluir `filename: true` junto a `url` (si no, devuelve `url: null`).

### REST API — `forceSelect` (requiere hooks)

Define, a nivel de configuración, qué campos deben seleccionarse siempre en la proyección, aunque la query los excluya, para que `beforeRead`/`afterRead` y el access control reciban el doc completo.

- **R15** Propiedad `forceSelect` en `Collection` — campos siempre incluidos en la proyección aunque `select` los excluya.
- **R16** Aplica a list, find-by-id y globals (REST y Local API).

> **Nota:** `forceSelect` solo existe en `Collection` (paridad con Payload); en `Global` no está soportado por el contrato. Una columna en `forceSelect` nunca se recorta en la proyección anidada (R8).

### Local API

- **R17** `select` en `find({ collection, select })` — reutilizando la lógica de `parseQuery` / proyección de BD.
- **R18** `select` en `findByID({ collection, id, select })` y globals.
- **R19** Modo include / exclude (mismo contrato que REST) y `id` siempre incluido.
- **R20** `select` vacío (`select: {}`) → solo `id` en el resultado.
- **R21** `populate` en `find({ collection, populate })` — override de `defaultPopulate` por consulta, limitando los campos poblados (mismo comportamiento que REST).
- **R22** `defaultPopulate` de la colección relacionada aplica igualmente al poblar desde Local API (misma resolución vía `getCollection`).

## Semántica de `select` anidado (R8)

`group`, `array` y `blocks` se guardan como una única columna JSONB, así que la proyección de sus sub-claves ocurre en la capa de lectura (`projectNested` en `src/lib/select.ts`), antes de `beforeRead`: los hooks y el access control ven el mismo doc que se devuelve.

- El include/exclude se decide **por nivel**: basta una hoja `true` en cualquier nivel para que ese nivel sea include.
- `group`: si todas sus sub-claves quedan fuera, la columna se omite del resultado.
- `array`: cada fila se proyecta con la misma regla y conserva su posición aunque quede vacía.
- `blocks`: `blockType` y `blockName` nunca se recortan; cada item se proyecta con los campos de su bloque. Un bloque no resoluble se devuelve sin recortar.
- `json` es hoja: su shape no es schema, así que un `select` anidado sobre él no lo recorta.
- Un objeto vacío (`select[address]={}`) no excluye nada: la columna llega entera.
- Una columna en `forceSelect` (R15) no se recorta.
- Las relaciones dentro de contenedores (`group`/`array`) no se pueblan: solo se recortan sus hermanos.
- El anidamiento máximo es 20 niveles (el mismo límite que `depth` en `qs`); un valor inválido en una ruta devuelve 400 con el path completo (`select inválido en 'address.city'`).
- Aplica igual a `populate`/`defaultPopulate`: los docs relacionados se proyectan con la misma regla.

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

### 6. `GET /api/posts?select[address][city]=true&select[gallery][alt]=true` — `select` anidado

```json
{
  "docs": [
    {
      "id": "d32e6833-505a-4880-b749-62b5fc69e6ff",
      "address": { "city": "Madrid" },
      "gallery": [{ "alt": "Fachada" }]
    }
  ]
}
```

- La columna llega porque el include es de una hoja anidada; dentro de cada contenedor solo se devuelven las sub-claves pedidas.

### 7. Local API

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

const nested = await flexicms.findByID({
  collection: 'posts',
  id: '1',
  select: { address: { city: true } },
})
console.log(nested?.address) // { city: '...' }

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
- [x] R8: `select` anidado en `group`/`array`/`blocks` (include/exclude por nivel, `blockType` preservado, `json` como hoja) en REST y Local API, incluido `populate`.
- [x] R14: `filename` forzado y `url` materializada en los docs de colecciones `upload` poblados.
- [x] R15–R16: `forceSelect` en `Collection` (aplica a list, find-by-id y globals, REST y Local API).
- [x] R17–R22: `select`/`populate`/`defaultPopulate` en la Local API.
- [ ] R16 en `Global`: no soportado por el contrato (paridad con Payload: `forceSelect` solo en `Collection`).

## Fuera de alcance

- `forceSelect` en `Global`.
- Poblar relaciones declaradas dentro de contenedores de datos (`group`/`array`).
- `where` anidado dentro de `select` y anidamiento de `forceSelect` por sub-clave.

## Desviaciones del contrato

- Sintaxis de entrada igual a `where`: bracket notation `select[title]=true` vía `qs` (ya disponible en `parse-where.ts`).
- Con relaciones: si `select` excluye un campo relación, no se poblará (`populate.ts` no procesará ese campo).
- R7 (proyección en BD) se mantiene para las columnas; las sub-claves de `group`/`array`/`blocks` se recortan en la capa de lectura, porque en Postgres son una única columna JSONB y no hay dotted paths que proyectar.
- La Local API y `forceSelect` ya no son futuras: están implementados en `operations.ts` y `populate.ts` (REST delega en la Local API).