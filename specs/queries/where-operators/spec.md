# Spec Where Operators — FlexiCMS

- **Referencia:** `docs/queries/overview.mdx` (Payload)
- **Ámbito:** Gramática completa de operadores de query (`where`), tipado de `Where` y parser de entrada REST.
- **Última actualización:** 2026-09-24
- **Extiende:** `../queries/geo-nested/spec.md` — dot notation sobre contenedores (`group`/`array`/`blocks`) resuelve `point` anidados para los operadores geo (`near`/`within`/`intersects`); los paths a hojas no-`point` siguen esta spec.

## Requisitos

### Tipos `Where` / `Operators`

- **R1** Definir tipo `Operator` y `Where` en `packages/db/src/types.ts` — junto a `ListOptions`, no en archivo separado.
- **R2** Tipar `ListOptions.where?: Where` — acepta operadores y shorthand (`FieldValue` / `FieldValue[]`).
- **R3** Re-exportar `Where` y `Operator` desde `src/lib/flexi/index.ts` — como ya hace con `DatabaseAdapter` y `ListOptions`.

### Operadores en los adaptadores

Traducción de cada operador a SQL (Postgres) y filtro (Mongo):

- **R4** `equals` — Postgres `=`, Mongo `{ $eq }` — en forma de operador (`{ campo: { equals: v } }`).
- **R5** `in` — Postgres `IN (...)`, Mongo `{ $in }` — en forma de operador (`{ campo: { in: [...] } }`).
- **R6** `not_equals` — Postgres `<>`, Mongo `{ $ne }`.
- **R7** `greater_than` — Postgres `>`, Mongo `{ $gt }` — numérico / fecha.
- **R8** `greater_than_equal` — Postgres `>=`, Mongo `{ $gte }` — numérico / fecha.
- **R9** `less_than` — Postgres `<`, Mongo `{ $lt }` — numérico / fecha.
- **R10** `less_than_equal` — Postgres `<=`, Mongo `{ $lte }` — numérico / fecha.
- **R11** `like` — Postgres `ILIKE '%..%'` por palabra, Mongo regex `(?=...)` case-insensitive — palabras en cualquier orden.
- **R12** `contains` — Postgres `ILIKE '%..%'`, Mongo regex case-insensitive.
- **R13** `not_in` — Postgres `NOT IN (...)`, Mongo `{ $nin }`.
- **R14** `exists` — Postgres `IS NULL` / `IS NOT NULL`, Mongo `{ $exists }` — valor `true`/`false`.
- **R15** `all` — Postgres error explícito (intencional), Mongo `{ $all }` — solo Mongo, como en Payload.
- **R16** `and` / `or` — Postgres `AND` / `OR` anidado, Mongo `{ $and }` / `{ $or }` — profundidad libre.
- **R17** shorthand (`{ campo: v }` / `{ campo: [a,b] }`) — Postgres `=` / `IN (...)`, Mongo `{ $eq }` / `{ $in }` — retrocompat FlexiCMS; mapea a `equals`/`in`.

### Parser REST de entrada

Cómo se recibe `where` desde el endpoint:

- **R18** Sintaxis JSON (`?where={"color":{"equals":"mint"}}`) — retrocompat, parseado en `src/lib/parse-where.ts`.
- **R19** Sintaxis query-string de Payload (`?where[color][equals]=mint`) — parseada con `qs` (`src/lib/parse-where.ts`).
- **R20** Parseo en `parseWhere` — `src/lib/parse-where.ts`, compartido por `[col].ts` y `[col]/count.ts`.

### Nested properties (dot notation)

Campos de relaciones consultados por su path (`?where[author.name][equals]=Alice` filtra los posts cuyo autor relacionado tiene `name = "Alice"`):

- **R21** Todos los operadores del bloque B aplican a la hoja anidada (`equals`, `not_equals`, `in`/`not_in`, comparadores numéricos/fecha, `like`/`contains`, `exists`).
- **R22** `and` / `or` combinados con nested — por subárbol; se conservan las condiciones locales no anidadas.
- **R23** Multi-nivel (`author.team.name`) — resolución por recursión con límite de profundidad (`MAX_RELATION_DEPTH`) para relaciones self-referencing.
- **R24** Error claro cuando el path no es un campo relacional — 400: `Campo no relacional para nested property`.

## Ejemplos de resultados esperados

### JSON

```txt
# equals
http://localhost:4321/api/posts?where={"rating":{"equals":4.8}}
# not_equals (excluye NULL)
http://localhost:4321/api/posts?where={"rating":{"not_equals":4.8}}
# in
http://localhost:4321/api/posts?where={"rating":{"in":[3.5,5]}}
# like (palabras en cualquier orden, case-insensitive)
http://localhost:4321/api/posts?where={"body":{"like":"quick fox"}}
# and
http://localhost:4321/api/posts?where={"and":[{"rating":{"greater_than_equal":3.5}},{"published":{"equals":true}}]}
```

### Bracket notation (formato qs)

```txt
http://localhost:4321/api/posts?where[rating][equals]=4.8
http://localhost:4321/api/posts?where[rating][in][0]=3.5&where[rating][in][1]=5
http://localhost:4321/api/posts?where[or][0][slug][equals]=post-1&where[or][1][rating][less_than]=2
http://localhost:4321/api/users?where[role][in][0]=admin&where[role][in][1]=editor
```

### Nested properties (dot notation)

```txt
# equals sobre relación
http://localhost:4321/api/posts?where[author.name][equals]=Alice
# in / not_in sobre nested
http://localhost:4321/api/posts?where[author.role][in][0]=admin&where[author.role][in][1]=editor
# and combinado (condición anidada + condición local)
http://localhost:4321/api/posts?where[and][0][author.name][equals]=Alice&where[and][1][published][equals]=true
# count sobre nested
http://localhost:4321/api/posts/count?where[author.role][equals]=admin
```

## Criterios de aceptación (Definition of Done)

- [x] R1–R3: tipos `Where`/`Operator` + re-export.
- [x] R4–R17: operadores completos en ambos adaptadores.
- [x] R18–R20: parser REST (JSON retrocompat + query-string Payload).
- [x] R21–R24: nested properties con todos los operadores, multi-nivel y error claro.

## Pendientes

- **Geolocalización (`near`, `within` e `intersects`):** implementada con el campo `point` — ver `../geo-operators/spec.md` (Fase B).
- `all` en Postgres — rechazo explícito con error (solo aplica en Mongo), como el contrato de Payload.

## Desviaciones del contrato

- **Shorthand retrocompat:** `{ campo: valor }` → `equals` y `{ campo: [a, b] }` → `in` es una extensión de FlexiCMS; no forma parte del contrato de Payload.
- `parseWhere` intenta JSON primero, luego usa `qs.parse` para query-string Payload si falla (retrocompatibilidad total con clientes existentes). Dependencia: `qs` (la misma que recomienda Payload).
- `normalizeExists` convierte los valores string `"true"`/`"false"` de `exists` en booleanos.