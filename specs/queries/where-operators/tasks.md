# Tasks Where Operators — FlexiCMS

Checklist de ejecución. Ver `plan.md` para el enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-09-09
- **Estado: 29/29 implementadas (100%)**

## Bloque A — Tipos `Where` / `Operators` (R1–R3)

- [x] Definir tipo `Operator` y `Where` en `packages/db/src/types.ts` — junto a `ListOptions`, no en archivo separado
- [x] Tipar `ListOptions.where?: Where` — acepta operadores y shorthand (`FieldValue` / `FieldValue[]`)
- [x] Re-exportar `Where` y `Operator` desde `src/lib/flexi/index.ts` — como ya hace con `DatabaseAdapter` y `ListOptions`

## Bloque B — Operadores en los adaptadores (R4–R17)

- [x] `equals` — Postgres `=`, Mongo `{ $eq }`
- [x] `in` — Postgres `IN (...)`, Mongo `{ $in }`
- [x] `not_equals` — Postgres `<>`, Mongo `{ $ne }`
- [x] `greater_than` — Postgres `>`, Mongo `{ $gt }` — numérico / fecha
- [x] `greater_than_equal` — Postgres `>=`, Mongo `{ $gte }` — numérico / fecha
- [x] `less_than` — Postgres `<`, Mongo `{ $lt }` — numérico / fecha
- [x] `less_than_equal` — Postgres `<=`, Mongo `{ $lte }` — numérico / fecha
- [x] `like` — Postgres `ILIKE '%..%'` por palabra, Mongo regex `(?=...)` case-insensitive
- [x] `contains` — Postgres `ILIKE '%..%'`, Mongo regex case-insensitive
- [x] `not_in` — Postgres `NOT IN (...)`, Mongo `{ $nin }`
- [x] `exists` — Postgres `IS NULL` / `IS NOT NULL`, Mongo `{ $exists }`
- [x] `all` — Postgres error explícito (intencional), Mongo `{ $all }`
- [x] `and` / `or` — Postgres `AND` / `OR` anidado, Mongo `{ $and }` / `{ $or }`
- [x] shorthand (`{ campo: v }` / `{ campo: [a,b] }`) — Postgres `=` / `IN (...)`, Mongo `{ $eq }` / `{ $in }`

### Archivos implicados

- `packages/db/src/postgres.ts` (`buildWhere`, `buildOperator`, `buildGroup`)
- `packages/db/src/mongo.ts` (`buildFilter`, `mongoOperator`, `toFilterCondition`)
- `packages/db/src/types.ts` (`Operator`, `FieldFilter`, `Where`; `DatabaseAdapter.list` / `count` aceptan `Where`)

## Bloque C — Parser REST de entrada (R18–R20)

- [x] Sintaxis JSON (`?where={"color":{"equals":"mint"}}`) — retrocompat, parseado en `src/lib/parse-where.ts`
- [x] Sintaxis query-string de Payload (`?where[color][equals]=mint`) — parseada con `qs` (`src/lib/parse-where.ts`)
- [x] Parseo en `parseWhere` — `src/lib/parse-where.ts`, compartido por `[col].ts` y `[col]/count.ts`

## Bloque D — Nested properties (dot notation) (R21–R24)

- [x] `equals` sobre nested (`author.name`) — `posts.author.name` → `users.name`
- [x] `not_equals` sobre nested — `?where[author.name][not_equals]=Alice`
- [x] `in` / `not_in` sobre nested — p. ej. `author.role in [admin, editor]`
- [x] comparadores sobre nested numérico/fecha — e.g. `author.rating greater_than 3`
- [x] `like` / `contains` sobre nested — `author.name like ali`
- [x] `exists` sobre nested — `author.name exists false` → usuarios sin `name`
- [x] `and` / `or` combinados con nested — por subárbol; se conservan las condiciones locales no anidadas
- [x] multi-nivel (`author.team.name`) — recursión con `MAX_RELATION_DEPTH`
- [x] error claro (path en campo no relacional) — 400: `Campo no relacional para nested property`

### Archivos implicados

- `src/lib/nested-where.ts` (`resolveNestedWhere`)
- `src/pages/api/[col].ts` (GET/PATCH/DELETE tras `parseWhere`)
- `src/pages/api/[col]/count.ts` (tras `parseWhere`)

## Notas de verificación

- Operadores probables vía seed: `GET /api/posts?where={"rating":{"equals":4.8}}`, bracket notation y nested sobre `author.*`.
- `all` en Postgres lanza error explícito; en Mongo `{ $all }`.