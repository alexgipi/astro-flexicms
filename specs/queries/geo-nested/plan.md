# Plan Geo Nested — FlexiCMS

Análisis de la implementación actual frente al contrato (`spec.md`) y enfoque para completar las brechas.

- **Última actualización:** 2026-10-14
- **Estado:** Implementado; la prueba de integración anidada se retiró al eliminar el fixture `places` de la configuración activa. No hay cobertura E2E anidada vigente; geo top-level conserva su prueba.
- **Prerrequisitos:** `../fields/point/spec.md`, `../fields/group/spec.md`, `../fields/array/spec.md`, `../fields/blocks/spec.md`, `../geo-operators/spec.md`, `../where-operators/spec.md`.

## Estado actual

- `resolveNestedWhere` trata toda key con `.` como relación, sin distinción de contenedores. Un path `address.location` → error `Campo no relacional para nested property`.
- `resolveGeoWhere` usa `flattenContainerFields` (solo top-level) → los points anidados no aparecen en `pointFields`; y bloquea `.` en Postgres con 400.
- Mongo convierte a GeoJSON solo points top-level; `2dsphere` solo sobre campos top-level.

## Brechas frente al contrato

| # | Brecha | Requisito | Resolución |
| --- | --- | --- | --- |
| G1 | `resolveNestedWhere` confunde contenedor con relación | R2 | Distinguir: primer segmento `relationship` → flujo actual; primer segmento contenedor (`group`/`array`/`blocks`) con leaf `point` → conservar key intacta; contenedor no-point → 400 claro |
| G2 | `resolveGeoWhere` no ve points anidados ni paths | R3 | Nuevo traversal `flattenFieldPaths` en `src/lib/layout.ts` (paths dotted descendiendo contenedores; layout transparente) |
| G3 | `findFieldByPath` no navega `blocks` | R2 | Añadir descenso por bloques (con `resolveBlocks` para blockReferences) |
| G4 | Postgres 400 duro con `.` y sin fetch para paths anidados | R4/R5 | Quitar 400; para paths anidados candidatos JS: fetch `{ root: exists }` → `getAtPath` → bbox/test JS → `in` |
| G5 | Mongo no convierte ni indexa points anidados | R7 | Convertir a GeoJSON en `storedPoints`/lectura con paths; `2dsphere` dotted (+ multikey) |

## Enfoque

1. **G1/G3** — `resolveNestedWhere`:
   - Al segmentar una key con `.`: si el primer segmento es `relationship` → comportamiento actual.
   - Si es `group`/`array`/`blocks` → resolver el path contra el árbol desde la colección (nuevo helper basado en `findFieldByPath` extendido para `blocks`). Si el leaf es `point` → `next[key] = value` (intacta). Si no → 400 claro.
   - `and`/`or`: por subárbol (ya existe). Orden de segmentación de `or` respecto a `and` se mantiene.
2. **G2** — `src/lib/layout.ts`: `flattenFieldPaths(fields, prefix?)` → `{ path, field, container }[]`:
   - `group` → desciende con `path + '.' + field.name`.
   - `array` → desciende igual (el path se refiere a la subfield de cada fila).
   - `blocks` → por cada bloque de `resolveBlocks(field)`, desciende por sus `fields` (path por nombre de campo, sin blockType).
   - `row`/`collapsible`/`tabs` → transparentes (aplana al nivel del padre como `flattenContainerFields`).
   - Incluye también top-level (path = nombre), para no duplicar lógica con top-level.
3. **G4** — `resolveGeoWhere`:
   - `pointFields` desde `flattenFieldPaths(collection.fields)` (map por `path`).
   - En la rama Postgres, si la key tiene `.` → `resolveFieldGeo` con fetch de candidatos JS: `db.list(slug, { where: { [root]: { exists: true } }, select: [root], limit: 0 })`, extraer puntos con `getAtPath`, prefilter bbox y test JS. Ids vacíos → `in: []`.
   - `near`: ids ordenados por distancia (el punto a menor distancia por documento); `near.ids` + `array_position` como en top-level.
   - Mongo: key dotted intacta (`next[key] = value`); `near.field` = key dotted.
4. **G5** — Mongo:
   - `storedPoints`/`normalizePoint`: recorrer paths de points (map por path) y convertir cada ocurrencia (`getAtPath` + set) → GeoJSON en escritura y `[lng, lat]` en lectura.
   - `ensureIndexes`: `collection.createIndex({ [path]: '2dsphere' })` para cada path, respetando `field.index !== false`.

## Orden de trabajo

1. Traversal `flattenFieldPaths` + `getAtPath` (G2, base de todo).
2. `resolveNestedWhere` (G1/G3).
3. `resolveGeoWhere` + fetch candidatos JS (G4).
4. Mongo storage anidado + índices (G5).
5. Verificación (script ampliado, tsc, oleadas, build) y docs.

## Riesgos / decisiones

- **`blockReferences`**: el traversal de `blocks` debe usar `resolveBlocks(field)` (resuelve globales) para que paths de bloques referenciados funcionen.
- **Duplicación de paths**: si dos bloques declaran el mismo nombre de subfield, el mapa `pointFields` debe quedar con una sola entrada (el primero; el valor se extrae de cada ítem igualmente). Sin ambigüedad funcional porque la extracción es dinámica por ítem.
- **Coste scan Postgres**: mismo tradeoff que top-level sin índice; documentado en spec.
- **Semántica "cualquier ítem"**: en `array`/`blocks` un doc con múltiples puntos coincide si cualquiera cumple; `near` usa el mínimo. Es la lectura que hace Mongo nativo (multikey) y debe igualarse en Postgres con el test por ocurrencia.
- **Round-trip Mongo**: asegurar lectura siempre devuelve `[lng,lat]` (nunca GeoJSON) para no romper casting/validación/API.

## Seguimiento

- [x] Tasks completados (ver `tasks.md`, 2026-09-24).
- [x] Brechas G1–G5 implementadas y verificadas en Postgres; G5 (Mongo) por código sin asserts E2E.
