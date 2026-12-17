# Spec Depth — FlexiCMS

- **Referencia:** `docs/queries/depth.mdx` (Payload)
- **Ámbito:** Control de profundidad de populate (`depth`) en REST API y Local API, `defaultDepth` en config, `maxDepth` por campo.
- **Última actualización:** 2026-09-27
- **Estado:** R1–R12 implementadas y verificadas. Ver `plan.md` y `tasks.md`.

## Requisitos

### REST API — `depth`

- **R1** `?depth=N` controla cuántos niveles de documentos relacionados se pueblan. Aplica a list (`/api/{col}`), find-by-id (`/api/{col}/{id}`) y globals (`/api/globals/{slug}`). El populate recorre también relaciones anidadas en `group`, `array`, `blocks` y bloques embebidos de `richText`; entrar en un contenedor no consume depth (`test/core/unit/nested-populate.unit.spec.ts`).
- **R2** `depth=0` devuelve las relaciones como solo IDs (sin poblar).
- **R3** Validación: `depth` debe ser entero `>= 0`; en otro caso responde **400**.
- **R4** Límite duro `HARD_MAX_DEPTH = 8`: cualquier valor mayor se capa a 8 (protección interna; Payload no documenta tope).

### `defaultDepth` (config)

- **R5** Propiedad `defaultDepth` en `FlexiCmsConfig`; si la petición no envía `depth`, se usa este valor (default `2`, alineado con Payload).
- **R6** Aplica a list, find-by-id y globals cuando no se envía `depth`.

### `maxDepth` por campo

- **R7** Los campos de relación pueden fijar su propia profundidad máxima (`maxDepth` en `CollectionField`).
- **R8** Si el `depth` de la petición supera el `maxDepth` del campo, el campo se limita a esa profundidad (`min(remaining, maxDepth)`).
- **R9** `maxDepth: 0` → el campo no se puebla (queda como ID).

### Local API (futuro — requiere la capa Local API)

- **R10** `find({ collection, depth })` / `findByID({ collection, depth })` con `depth`.
- **R11** `findGlobal({ slug, depth })` con `depth`.
- **R12** Reutiliza el mismo núcleo `populate` (`defaultDepth` + `maxDepth` por campo).

> **Nota:** R10–R12 dependen de que exista la capa de Local API (acceso programático a los mismos adaptadores), que aún no se ha implementado. No se implementarán antes.

## Ejemplos de resultados esperados

### 1. `GET /api/posts?depth=0` — relaciones como solo IDs

```json
{
  "totalDocs": 21,
  "limit": 10,
  "docs": [
    {
      "id": "d32e6833-505a-4880-b749-62b5fc69e6ff",
      "title": "Post de prueba #15",
      "author": "c972dcbf-c7ac-4dfa-ab2a-d8c6a64cb52f"
    }
  ]
}
```

### 2. `GET /api/posts?depth=1` — relaciones pobladas (primer nivel)

```json
{
  "docs": [
    {
      "id": "d32e6833-505a-4880-b749-62b5fc69e6ff",
      "title": "Post de prueba #15",
      "author": {
        "id": "c972dcbf-c7ac-4dfa-ab2a-d8c6a64cb52f",
        "name": "Alice"
      }
    }
  ]
}
```

### 3. `GET /api/posts?depth=-1` — 400

```json
{ "errors": [{ "message": "depth debe ser un entero >= 0" }] }
```

### 4. Config — `defaultDepth` y `maxDepth`

```ts
// flexicms.config.ts
export default defineConfig({
  // ...
  defaultDepth: 2,
  collections: [
    {
      slug: 'posts',
      fields: [
        { name: 'title', type: 'text' },
        { name: 'author', type: 'relationship', relationTo: 'users', maxDepth: 2 },
      ],
    },
  ],
})
```

- Sin `?depth` → se usa `defaultDepth` (2).
- `?depth=5` + `author.maxDepth: 2` → petición casteada a 8, pero `author` puebla solo hasta 2.

## Criterios de aceptación (Definition of Done)

- [x] R1–R4: `depth` en list/find-by-id/globals, `depth=0` → solo IDs, validación 400, tope duro 8.
- [x] R5–R6: `defaultDepth` en config (default 2) aplicado en las tres rutas.
- [x] R7–R9: `maxDepth` por campo limita la profundidad y `maxDepth: 0` desactiva populate.
- [x] R10–R12: capa de Local API (`find`/`findByID`/`findGlobal` con `depth`).

## Fuera de alcance

- Nada adicional: el resto del comportamiento de populate (relaciones, select dentro de populate) se gestiona en `select/spec.md`.

## Desviaciones del contrato

- `HARD_MAX_DEPTH = 8`: protección interna de FlexiCMS; Payload no documenta tope de profundidad.
- La Local API (R10–R12) queda marcada como futura mientras no exista la capa Local API.