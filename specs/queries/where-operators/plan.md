# Plan Where Operators — FlexiCMS

Análisis de la implementación actual frente al contrato (`spec.md`).

- **Última actualización:** 2026-09-09
- **Estado:** ejecutado — 29/29 implementado y verificado. No quedan brechas frente al contrato.

## Estado actual (implementado)

### Bloque A — Tipos `Where` / `Operators`

- `Operator`, `FieldValue`, `FieldFilter` y `Where` recursivo con `and`/`or` en `packages/db/src/types.ts`, junto a `ListOptions` (no en archivo separado). `ListOptions.where` acepta operadores y shorthand (`FieldValue` / `FieldValue[]`).
- Re-export de `Where`/`Operator` desde `src/lib/flexi/index.ts` (como `DatabaseAdapter` y `ListOptions`).

### Bloque B — Operadores en los adaptadores

- Postgres: `buildWhere`, `buildOperator`, `buildGroup` en `packages/db/src/postgres.ts`.
- Mongo: `buildFilter`, `mongoOperator`, `toFilterCondition` en `packages/db/src/mongo.ts`.
- `all` solo Mongo (Postgres lanza error explícito). `null` → `IS NULL` en Postgres, igualdad con `null` en Mongo.
- Shorthand retrocompat mapea a `equals`/`in`.

### Bloque C — Parser REST de entrada

- `parseWhere` en `src/lib/parse-where.ts`: intenta JSON primero, luego `qs.parse`. Compartido por `[col].ts` y `[col]/count.ts`. `normalizeExists` convierte strings `"true"`/`"false"` de `exists`.
- Dependencia `qs` (la misma que recomienda Payload).

### Bloque D — Nested properties (dot notation)

- Resolución en dos pasos sobre la capa de API (`src/lib/nested-where.ts`):
  1. Recorrer el árbol `where` buscando claves con `.`.
  2. Primer segmento → campo relación (`relationTo`); el resto del path se resuelve contra los fields de la colección relacionada.
  3. Agrupar condiciones del mismo campo relación (AND) → pre-query de IDs sobre la colección relacionada (`getDb().list`).
  4. Reemplazar las condiciones anidadas por `{ campo: { in: [ids] } }` (IDs vacíos → `in: []`, sin match).
  5. Multi-nivel (`author.team.name`) resuelto por recursión, con `MAX_RELATION_DEPTH` (5) para relaciones self-referencing.
  6. El operador y el operando se conservan intactos: la resolución solo reescribe el path.
  7. Sin cambios en los adaptadores; funciona igual en Postgres y Mongo.
- Error claro si el path no es relacional → 400.

## Brechas frente al contrato

Ninguna. 29/29 items implementados.

## Enfoque aplicado (histórico)

1. **Bloque A** fue prerrequisito de B y C (`Where` tipado antes de refactorizar adaptadores).
2. **Bloque B** requirió duplicar la lógica en ambos adaptadores (Postgres + Mongo).
3. **Bloque C** (parser REST): JSON retrocompat + query-string Payload.
4. **Bloque D** (nested properties): frontend de resolución en dos pasos sin tocar adaptadores.

## Riesgos

- Cambios en `Where` deben mantener el shorthand retrocompat (extensión FlexiCMS).
- Los operadores geo (`near`, `within`, `intersects`) se implementaron sobre el campo `point` en `../geo-operators/spec.md` (Fase B) y añadieron los tipos geo a `Operator`/`FieldFilter` manteniendo la gramática `and`/`or` existente.