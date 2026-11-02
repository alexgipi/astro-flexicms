# Tasks Sort — FlexiCMS

Checklist de ejecución. Orden: Fase 1 → 4. Ver `plan.md` para el enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-09-27
- **Estado: R1–R11 implementadas y verificadas en postgres (mongo sin instancia para verificación live)**

## Fase 1 — Campo único en REST (hecho)

- [x] `parseQuery` soporta `?sort=field` (asc) y `?sort=-field` (desc) — `src/pages/api/[col].ts`
- [x] `sort=-` (sin campo) → 400 `sort inválido`
- [x] Default `createdAt` desc cuando no hay `sort` (en `parseQuery` y en el fallback de adaptadores)
- [x] Orden a nivel de BD: postgres `ORDER BY` (`packages/db/src/postgres.ts`), mongo `cursor.sort` (`packages/db/src/mongo.ts`)

## Fase 2 — Múltiples campos en REST (R6/R7)

- [x] **B1** Cambiar `ListOptions.sort` a `{ field: string; direction: 'asc' | 'desc' }[]` (`packages/db/src/types.ts:47`, tipo `SortKey`)
- [x] **B1** Ajustar `packages/db/src/migrate.ts` al nuevo tipo (array)
- [x] **B2** Parsear coma en `parseQuery` (`?sort=priority,-createdAt`) → lista de claves
- [x] **B2** Parsear array vía `params.getAll('sort')` (`?sort=priority&sort=-createdAt` y mixto `?sort=priority,-createdAt&sort=-rating`) → lista de claves
- [x] **B2** Mantener default `createdAt` desc si no llega ningún `sort`; `sort=-` o item vacío → 400
- [x] **B3** Postgres: `ORDER BY` múltiple vía `sql.join` (respetando orden asc/desc por clave)
- [x] **B3** Mongo: objeto sort multi-clave preservando el orden de la lista (`packages/db/src/mongo.ts`)
- [~] **Verificar** con adaptador real — postgres ✅ (coma, array y mixto); **mongo pendiente** (no hay instancia Mongo disponible)

## Fase 3 — Validación de campo conocido (R8)

- [x] **B4** Validar campos de sort contra `knownColumns(collection)` (`src/lib/select.ts`) — en `GET` (`src/pages/api/[col].ts`)
- [x] **B4** Campo inexistente → 400 con mensaje claro (`sort inválido: campo 'x' no existe`)

## Fase 4 — `index: true` (R9)

- [x] **B5** Añadir `index?: boolean` a `CollectionField` (`src/lib/flexi/types.ts`)
- [x] **B5** `ensureIndexes`: índice no único para campos con `index: true` (postgres y mongo)
- [x] **B5** `flexicms.config.ts`: `rating` marcado con `index: true` → se creó `posts_rating_idx` en postgres ✅
- [x] **B5** Documentar la propiedad en la doc de indexes — `docs/database/indexes.mdx` cubre `index: true` en campo ✅

> **Nota:** `docs/database/indexes.mdx` también documenta índices compuestos (`indexes` en Collection Config) y campos localizados. Ni los compuestos ni la localización están implementados en FlexiCMS aún (fuera del ámbito de este spec).

## Fase 5 — Local API (R10/R11) ✔

- [x] **B6** `find({ collection, sort: [{ field: 'createdAt', direction: 'desc' }] })` — la Local API reutiliza `ListOptions.sort` (`SortKey[]`), el mismo tipo que los adaptadores
- [x] **B6** Multi-clave: `find({ collection, sort: [{ field: 'title', direction: 'asc' }, { field: 'id', direction: 'desc' }] })`
- [x] **Nota de contrato:** el string (`'-createdAt'`, `'priority,-createdAt'`) es la sintaxis de REST (`?sort=`) y de `joins[...][sort]`; en el `find` de la Local API el orden es el array de `SortKey` (`src/lib/local-api/types.ts`)

> Verificado en `test/local-api/local-api-test.int.spec.ts`: orden descendente y multi-clave sobre postgres.

## Notas de verificación

- Verificado en postgres (dev server): campo único asc/desc, coma (`?sort=rating,-createdAt`), array (`?sort=rating&sort=-createdAt`), mixto (`?sort=-rating,createdAt`), `sort=-` → 400 y campo inexistente → 400.
- Local API: `sort: [{ field, direction }]` (simple y multi-clave) → `ORDER BY` en postgres.
- Mongo: cambios compilados (typecheck/build) pero **sin verificación live** (no hay instancia Mongo levantada).