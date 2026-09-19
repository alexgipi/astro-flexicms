# Plan Sort — FlexiCMS

Análisis de la implementación actual frente al contrato (`spec.md`) y enfoque para completar las brechas.

- **Última actualización:** 2026-09-09
- **Estado: ejecutado** — B1–B5 implementados y verificados (postgres); doc `docs/database/indexes.mdx` cubre `index: true` (B5 cerrado). Pendiente: verificación live en mongo, y B6 (Local API, bloqueado).

## Estado actual (implementado: R1–R5)

El sort de campo único ya funciona en REST:

- `parseQuery` en `src/pages/api/[col].ts:50-58`:
  - lee `?sort=field` (asc) y `?sort=-field` (desc) vía `params.get('sort')`
  - `sort=-` → 400 `sort inválido`
  - sin `sort` → `{ field: 'createdAt', direction: 'desc' }`
- Tipo: `ListOptions.sort?: { field: string; direction: 'asc' | 'desc' }` (`src/lib/db/types.ts:47`) — **una sola clave**.
- Postgres: `ORDER BY ${field} ASC|DESC` (`src/lib/db/postgres.ts:179-183`).
- Mongo: `cursor.sort({ [field]: 1|-1 })` (`src/lib/db/mongo.ts:168-171`).
- Ambas BD tienen el default `createdAt DESC` también como fallback propio (además del de `parseQuery`).

Confirma R1, R2, R3, R4, R5.

## Brechas frente al contrato

| # | Brecha | Requisito | Impacto |
|---|--------|-----------|---------|
| G1 | `ListOptions.sort` solo soporta una clave | R6/R7 | Cambio de tipo a lista de claves |
| G2 | `parseQuery` no parsea coma ni array (`params.get` lee solo el primer valor) | R6/R7 | Parseo multi-campo |
| G3 | Adaptadores: solo un `ORDER BY` / un sort key | R6/R7 | Multi-orden en SQL y Mongo |
| G4 | No se valida que el campo exista → campo inexistente da 500 del adaptador | R8 | Validación con `knownColumns` |
| G5 | `CollectionField` no tiene `index`, `ensureIndexes` solo indexa `unique` | R9 | Soporte `index: true` |
| G6 | No existe la capa Local API | R10/R11 | Bloqueado (fuera de este plan) |

## Enfoque de implementación

### B1 — `ListOptions.sort` como lista (G1)

Cambiar el tipo en `src/lib/db/types.ts:47`:

```ts
sort?: { field: string; direction: 'asc' | 'desc' }[];
```

Ajustar consumidores:
- `src/pages/api/[col].ts` (`parseQuery` y default)
- `src/lib/db/postgres.ts` (construir `ORDER BY a ASC, b DESC`)
- `src/lib/db/mongo.ts` (construir objeto `{ a: 1, b: -1 }`)
- `src/lib/db/migrate.ts:47` (actualizar su `sort` al array `[{ field: 'createdAt', direction: 'asc' }]`)

### B2 — Parseo multi-campo en `parseQuery` (G2)

- Separar por coma si el valor contiene `,`: `?sort=priority,-createdAt`.
- Si hay múltiples valores de `sort` (array vía `qs`), usar `params.getAll('sort')` y procesar cada uno (cada item puede llevar `-`).
- Mantener el default `createdAt DESC` cuando no hay ningún `sort`.
- Cada clave se normaliza a `{ field, direction }`; si algún item queda vacío (`sort=-` o coma rara) → 400 `sort inválido`.

**Pendiente de decidir:** el caso mixto (`?sort=priority,-createdAt&sort=-rating`) — se tratará como que cada valor de `params.getAll('sort')` puede contener comas y se concatenan en orden.

### B3 — Ordenación multi-clave en adaptadores (G3)

- **Postgres:** `ORDER BY ${sql.identifier(f)} ASC|DESC, ${...}` con `sql.join`.
- **Mongo:** construir el objeto `Sort` iterando la lista en orden (las claves se mantienen en orden de inserción).

### B4 — Validación de campo conocido (G4)

- Reutilizar `knownColumns(collection)` de `src/lib/select.ts` (columnas builtin `id`/`createdAt`/`updatedAt` + campos de la colección).
- En `parseQuery` no hay acceso a `collection`; validar en `GET` (tras `getCollection`) o cambiar la firma de `parseQuery` para recibir la lista de columnas.
- Campo no incluido → 400 con mensaje claro (ej. `sort inválido: campo 'x' no existe`).
- Nota: los campos top-level de la colección ya están filtrados por `knownColumns`, cubriendo R8 para el caso de campos inexistentes.

### B5 — `index: true` en `CollectionField` (G5)

- Añadir `index?: boolean` a `CollectionField` (`src/lib/flexi/types.ts`).
- Ampliar `ensureIndexes` en `postgres.ts` y `mongo.ts` para crear índice no único sobre esos campos además de los `unique`.
- Alineado con la nota de la doc (R9). La doc/spec de configuración de campos (próxima) documentará la propiedad.

### B6 — Local API (G6, bloqueado)

- Fuera de este plan. Se ejecutará cuando exista la capa Local API; reutilizará `parseQuery`/lógica de sort.

## Orden sugerido

1. B1 (tipo) — base para todo.
2. B2 (parseo) + B3 (adaptadores) — juntos, R6/R7.
3. B4 (validación) — R8.
4. B5 (index) — R9.
5. B6 — bloqueado.

## Riesgos

- Cambio de tipo rompe `migrate.ts` si no se actualiza.
- Mongo: el orden de las claves en el objeto `Sort` depende de preservar el orden de la lista de campos.
- Validar con colección real (postgres y mongo) para descartar campos con espacios/`-` en el nombre.