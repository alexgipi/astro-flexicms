# Tasks Índices — FlexiCMS

Checklist de ejecución. Ver `plan.md` para el enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-12-11
- **Estado:** ✅ F1–F4 completadas; verificación: typecheck db/core, tests adapter-contract/capabilities, db-conformance (memory + live PG/Mongo), unit R4.2/R5.2 y live introspection de defaults/compuestos (`pnpm test:indexes`).

## Fase 1 — Contrato y core (R1–R4.3, R5.2)

- [x] Formalizar R1/R2: JSDoc de `index`/`unique` en `CollectionField` (`packages/core/src/flexi/types.ts`) citando esta spec y las decisiones R2.2 (parcial no-vacío) / R2.3 (`disableUnique`).
- [x] Tipo `CollectionIndex { fields: string[]; unique?: boolean }` + opción `indexes?: CollectionIndex[]` en Collection y Global (`packages/core/src/flexi/types.ts`).
- [x] Validación R4.2 en `validateConfig` (`packages/core/src/flexi/config-helpers.ts`): `indexes` vacío, `fields` vacío, duplicados en un índice, campos inexistentes en el schema efectivo (top-level tras aplanar `group`).
- [x] Warning R5.2 en `validateConfig`: campo dentro de `array`/`blocks` con `index`/`unique` → advertencia informativa (no error).
- [x] Miembro opcional `ensureCompoundIndexes?(name, indexes)` en `DatabaseAdapter` + JSDoc con referencia a esta spec + unión `OptionalAdapterMethod` + capacidad `compoundIndexes` en el resolvedor (`packages/db/src/types.ts`, `capabilities.ts`).
- [x] Invocación desde `ensureSchema` tras `ensureIndexes` para collections y globals, con warning de degradación si el adapter no declara el miembro (`packages/core/src/collections.ts:327,364`).
- [x] Aserciones de contrato: `Equal` del nuevo miembro + capacidad en `packages/db/tests/adapter-contract.test.ts` / `capabilities.test.ts`.

### Archivos implicados

- `packages/core/src/flexi/types.ts` (`CollectionIndex`, `indexes?`, JSDoc de `index`/`unique`)
- `packages/core/src/flexi/config-helpers.ts` (R4.2 + R5.2)
- `packages/db/src/types.ts` + `capabilities.ts` (contrato + capacidad)
- `packages/core/src/collections.ts` (`ensureSchema`)

## Fase 2 — Postgres (R3, R4.4–R4.5)

- [x] `ensureCompoundIndexes` en `postgresAdapter`: `CREATE [UNIQUE] INDEX IF NOT EXISTS` con nombre determinista `${table}_${fields.join('_')}_cidx` (truncado+hash estilo `orderableRank` si excede 63 chars).
- [x] Defaults R3: índices de `createdAt`/`updatedAt` idempotentes en `ensureIndexes`.
- [x] Tests unit (`packages/db/tests/`): introspección de `pg_indexes` (nombre, columnas, unicidad, idempotencia re-run) + defaults. — Cubierto por el int spec live `test/db-conformance/indexes-adapter.int.spec.ts` (PG): `pg_indexes` lista `${table}_createdAt_idx`/`${table}_updatedAt_idx` y `${table}_title_views_cidx` (columnas, `CREATE UNIQUE INDEX`, re-run idempotente, truncado+hash >63 chars, rechazo SQLSTATE `23505`).

## Fase 3 — MongoDB (R3, R4.4–R4.5)

- [x] `ensureCompoundIndexes` en `mongoAdapter`: `createIndex({ f1: 1, ... }, { unique, name })` con nombre determinista.
- [x] Defaults R3: índices `createdAt`/`updatedAt` con nombre explícito no colisionable.
- [x] Tests unit (`packages/db/tests/`): `collection.indexes()` (key, unique, name, idempotencia) + defaults. — Cubierto por el int spec live `test/db-conformance/indexes-adapter.int.spec.ts` (Mongo): `collection.indexes()` lista defaults `${table}_createdAt_idx`/`${table}_updatedAt_idx` (key correcta, no únicos) y `${table}_title_views_cidx` (key ordenada, `unique: true`, rechazo `E11000`, re-run idempotente).

## Fase 4 — Conformance y cierre (R4 conformance, docs, cross-refs)

- [x] Check de compuestos + defaults en `runDatabaseConformance` (`packages/db/src/conformance.ts`) — `MemoryDatabase` registra el miembro como no-op; la corrida live Postgres/Mongo lo ejercita. — Live PG/Mongo en verde 2026-12-11 (`pnpm test:db-conformance` con `DATABASE_URL`/`MONGO_URI`); defaults R3 con doble pasada idempotente.
- [x] Desviaciones R2.2/R5/R6 documentadas en `packages/db/README.md` (sección de índices).
- [x] Consolidación del nuevo miembro en `../adapter-interface/` (patrón de su F4: unión + JSDoc + `Equal` ya hechos en F1; cita mutua) y referencia desde `../postgres-adapter/` / `../mongodb-adapter/`. — Cerrado 2026-12-11: `specs/database/adapter-interface/spec.md` (R1.2 lista `ensureCompoundIndexes` + DoD F4 con `indexes F1` en los miembros consolidados) y JSDoc del contrato en `packages/db/src/types.ts`.
- [x] Marcar el DoD de `spec.md` según evidencia y actualizar `plan.md`, `tasks.md` y `specs/README.md` en el mismo commit.

## Notas de verificación

- Los tests existentes de `index`/`unique` (single-field, parcial no-vacío, `disableUnique`) pasan a ser evidencia de R1/R2: `packages/db/tests/*` + `test/versions/versions-adapter.int.spec.ts`.
- R4.2/R5.2 (unit): `test/core/unit/indexes-config.unit.spec.ts` (13 checks). R3/R4.4/R4.5 con introspección live: `test/db-conformance/indexes-adapter.int.spec.ts` (PG `pg_indexes` + Mongo `collection.indexes()`), agrupados en `pnpm test:indexes`.
- Conformance: `pnpm test:db-conformance` (memory siempre; Postgres/Mongo live con `DATABASE_URL`/`MONGO_URI`).
- Contract: `pnpm --filter @flexicms/db typecheck` + `pnpm test:adapter-interface`.
