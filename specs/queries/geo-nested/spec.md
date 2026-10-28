# Spec Geo Nested — FlexiCMS

- **Referencia:** `docs/fields/point.md` (Payload) y `docs/queries/overview.mdx` (Payload); parity con el soporte de Payload de `where[address.location][near]` sobre un `point` dentro de `group`/`array`/`blocks` (dot notation).
- **Ámbito:** aplicar los operadores espaciales `near`, `within` e `intersects` (`../geo-operators/spec.md`) a campos `point` **anidados** dentro de `group`, `array` y `blocks`, con la misma semántica y coherencia `find`/`count`.
- **Última actualización:** 2026-10-14
- **Estado:** Implementado y verificado históricamente en Postgres; el test de integración se retiró al eliminar el fixture `places` de la configuración activa. No hay cobertura E2E anidada vigente. Mongo implementado por código, sin asserts E2E.
- **Depende de:** `../geo-operators/spec.md`, `../where-operators/spec.md`, `../fields/group/spec.md`, `../fields/array/spec.md`, `../fields/blocks/spec.md`, `../fields/point/spec.md`.

## Contexto

Los operadores geo se implementaron solo para campos `point` **top-level** (`../geo-operators/spec.md`). Payload permite consultar un point anidado con dot notation sobre cualquier contenedor:

```ts
const query: Where = {
  'address.location': { near: { point: [2.1734, 41.3851], maxDistance: 100 } },
}
```

En FlexiCMS hoy esto no funciona:

- `resolveNestedWhere` (`src/lib/nested-where.ts`) interpreta **toda** key con `.` como relación → `findRelation('address')` devuelve `undefined` → 400 `Campo no relacional para nested property`.
- `resolveGeoWhere` (`src/lib/geo-where.ts`) construye su mapa `pointFields` con `flattenContainerFields`, que **no desciende** a `group`/`array`/`blocks`; el path `address.location` no está en el mapa.
- El adaptador Postgres tiene un 400 duro cuando la key contiene `.` (`geo-where.ts:204-206`).

Almacenamiento relevante (de las specs de campos):

- **`group`**: objeto plano `{ field: value }`; Postgres columna `JSONB`, Mongo subdocumento.
- **`array`**: fila `{ field: value }` por ítem; Postgres `JSONB` array, Mongo array de subdocumentos.
- **`blocks`**: ítem `{ blockType, blockName?, ...fields }`; Postgres `JSONB` array, Mongo array de subdocumentos. El esquema del ítem depende de `blockType` (`resolveBlocks`).
- Un `point` dentro de un contenedor se guarda en Postgres como `[lng, lat]` (`DOUBLE PRECISION[]` dentro del JSONB) o en Mongo como array BSON `[lng, lat]` — **sin** convertir a GeoJSON (la conversión a GeoJSON de `mongo.ts` solo cubre top-level).

## Requisitos

### R1 — Paths de colección: dotted notation sobre contenedores

- Un `where` puede referirse a un `point` dentro de un contenedor con dot notation: `group.subfield`, `array.subfield`, `blocks.subfield`, y **anidación libre** de contenedores (`group.array.subfield` false; `blocks.subfield` donde `subfield` existe en el bloque).
- La resolución de paths NO cambia la semántica de `blockType` (el query se hace por path declarado, no por tipo de bloque).
- Solo es soportado el path cuyo **leaf es un `point`**; los operadores geo se aplican al valor de ese leaf. Otros types anidados (text, number, etc.) con operadores geo → 400 (ver R2).

### R2 — `resolveNestedWhere` y la distinción relación / contenedor

`src/lib/nested-where.ts` debe distinguir dos casos para una key con `.`:

- **Relación** (`relationship` de la colección): comportamiento actual (resolución recursiva a ids, R21–R24 de `../where-operators/spec.md`).
- **Contenedor + point**: si el primer segmento es un `group`/`array`/`blocks` de la colección y el path completo resuelve a un campo `point`, la key se **conserva intacta** en el `where` resultante (sin resolver el contenedor). La resolución geo la hace `resolveGeoWhere` (R3).
- Si el primer segmento es un contenedor pero el path NO resuelve a `point` → 400 claro (p. ej. `El path 'address.street' no apunta a un campo point; geo solo aplica a campos point anidados`).
- Si el primer segmento no es ni relación ni contenedor → 400 actual (`Campo no relacional para nested property`).

Herramienta necesaria: resolución de un path contra el árbol de fields **desde el nivel de la colección** (descendiendo `group`/`array`/`blocks`, y `row`/`collapsible`/`tabs` como transparentes). Reutilizar/extraer la lógica de `findFieldByPath` (`src/lib/flexi/config-helpers.ts`) — hoy soporta `group`/`array`/`row`/`collapsible`/`tabs` pero NO navega `blocks`; hay que añadirle el descenso por bloques (con `resolveBlocks` para blockReferences).

### R3 — `resolveGeoWhere` acepta paths anidados

- El mapa `pointFields` se construye con un **traversal con paths** (nuevo en `src/lib/layout.ts`, p. ej. `flattenFieldPaths`): devuelve `{ path: string, field, container }[]` descendiendo contenedores; `path` usa dot notation y los layout (row/collapsible/tabs) son transparentes.
- `resolveGeoWhere` consulta ese mapa con la key (ya sea `location` top-level o `address.location`).
- Se elimina el 400 duro de `key.includes('.')` postgres; la resolución para paths anidados usa el **fetch de candidatos JS** (R5).

### R4 — Semántica (paridad con top-level)

- `near` → orden ascendente por distancia; `maxDistance` filtra el radio. El "centro" es el mismo que en top-level.
- `within`/`intersects` → pertenencia del punto a la geometría GeoJSON.
- **Anidado múltiple**: en `array`/`blocks` un documento puede tener **varios** puntos bajo el mismo path (uno por ítem). Un documento **coincide si alguno de sus puntos** cumple la condición (`near` → el punto a menor distancia; `within`/`intersects` → cualquier punto contenido/intersectado). Es la semántica de Payload (por fila/bloque).

### R5 — Fetch de candidatos para paths anidados (Postgres)

En lugar del `geoCandidates` SQL (que solo opera sobre columnas top-level), para un path anidado:

1. Obtener los documentos con `{ rootContainer: { exists: true } }` (p. ej. `{ address: { exists: true } }`) + `select: [rootContainer]`.
2. Extraer el/los puntos del path en JS (`getAtPath`, R6).
3. Prefilter bbox JS (`centerBounds`/`geometryBounds`) y test exacto JS (`greatCircleDeg`/`geometryContains`), igual que el flujo top-level.
4. Reescribir a `{ id: { in: [ids] } }` con ids ordenados por distancia para `near` (`near.ids` + `array_position`, R4/R9 de geo-operators).

Paginación/count: la reescritura ocurre antes del adaptador → coherentes (igual que geo-operators R7/R8).

### R6 — Helpers de paths (`src/lib/geo.ts` o util nuevo)

- `getAtPath(doc, path): unknown[]` — extrae **todas** las ocurrencias del path en un doc (para `array`/`blocks` devuelve un punto por ítem; un path top-level devuelve el valor único). Recorre `group` → objeto; `array`/`blocks` → por ítem.
- `toGeoPoint` ya normaliza `[lng, lat]`/`{lon,lat}`/GeoJSON → reutilizarlo sobre cada ocurrencia.

### R7 — Adaptador Mongo: storage GeoJSON + índice dotted

- **Escritura**: convertir a GeoJSON cada `point` anidado dentro de `group`/`array`/`blocks` al persistir (en `mongo.ts`, `storedPoints`/`create`/`update`), y **normalizar a `[lng, lat]`** en lectura, igual que top-level (R5/R6 de geo-operators).
- **Índices**: crear `2dsphere` sobre el **path dotted** de cada point anidado (`{ 'address.location': '2dsphere' }`, soportado por Mongo en group y en array/blocks con multikey). Respetar `field.index !== false`.
- **Operadores**: `$nearSphere`/`$geoWithin`/`$geoIntersects` aplicados a la key dotted; Mongo resuelve de forma nativa incluyendo el multikey de array/blocks. Sin reescritura.
- `createTable`/validator no añade shape GeoJSON para subdocumentos anidados (el validator top-level ya es `{}` para contenedores) — desviación del criterio top-level (ver Pendientes).

### R8 — Coherencia de `count`

- `count` hereda la resolución (Mongo nativa; Postgres reescritura a `in`) → total coincide con `find` sin paginar. Idéntico a R8 de geo-operators.

### R9 — Integración en operaciones

- No requiere cambios de wiring: `find`/`count`/`updateMany`/`deleteMany` ya llaman `resolveNestedWhere` y luego `resolveGeoWhere`. Basta con que ambos acepten los paths.
- Compatible con `and`/`or` y sub-árboles (estructura del árbol intacta; solo se resuelven las hojas).

### R10 — REST y Local API

- `parseWhere` (`src/lib/parse-where.ts`) ya parsea dotted keys con `qs`/JSON → solo tipado aguas abajo. Ejemplos:

```txt
# near (JSON)
GET /api/posts?where={"address.location":{"near":{"point":[-3.70379,40.41678],"maxDistance":100}}}
# near (qs Payload)
GET /api/posts?where[address.location][near][point][0]=-3.70379&where[address.location][near][point][1]=40.41678&where[address.location][near][maxDistance]=100
# within (Polygon) sobre un blocks
GET /api/posts?where={"layout.point":{"within":{"type":"Polygon","coordinates":[[[9,19],[9,21],[11,21],[11,19],[9,19]]]}}}
```

- Local API: el mismo objeto `Where`.

## Criterios de aceptación (Definition of Done)

- [x] `group.subfield` (p. ej. `address.location`) con `near`/`within`/`intersects` en Postgres (REST + Local API). Mongo: código, sin asserts E2E.
- [x] `array.subfield` y `blocks.subfield` con múltiples ítems: coincide si **cualquier** ítem cumple; `near` ordena por el punto más cercano.
- [x] Anidación de contenedores (p. ej. `address.branches.location` = `group > array`).
- [x] Path a campo **no point** dentro de contenedor → 400 claro.
- [x] `count` == `find` (sin paginación) para cada caso.
- [~] Mongo: storage anidado GeoJSON round-trip (`[lng, lat]` en lectura/API), `2dsphere` dotted creado — implementado en `packages/db/src/mongo.ts`, **sin asserts por adapter** (desviación).
- [x] Verificación histórica: `tsc --noEmit`, oleadas (point/group/array/blocks), `astro build` y test de integración Postgres (12/12; script retirado posteriormente junto con el fixture `places`).
- [x] Documentación: nota en `docs/querying-documents.md` y referencias cruzadas en specs.

## Pendientes / desviaciones

- **Postgres**: sin PostGIS/GIST para anidados; el fetch de candidatos es scan JS sobre el contenedor (igual coste que el flujo top-level sin índice, ver `../geo-operators/plan.md` Riesgos). Aceptable en el MVP.
- **Mongo storage**: a diferencia de top-level, el validator `$jsonSchema` no fuerza shape GeoJSON dentro de subdocumentos (contenedores anidados son opacos `{}`); la conversión ocurre en `storedPoints` como en top-level.
- **Mongo sin asserts E2E**: la implementación (conversión anidada + `2dsphere` dotted) está hecha y pasa `tsc`; la verificación por adapter queda pendiente hasta tener un entorno Mongo en los tests (desviación del DoD).
- **`maxDistance`**: grados en Postgres y metros en Mongo `2dsphere` (misma desviación que `../geo-operators/spec.md`).
- **`blockType` en el query**: no se filtra por bloque; el path aplica a cualquier ítem del `blocks` cuyo schema lo declare.
- **`localized`/`i18n`/`richText`**: no aplican (sin soporte).
