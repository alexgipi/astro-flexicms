# Tasks Índices — FlexiCMS

Checklist de ejecución. Ver `plan.md` para el enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-12-11
- **Estado:** 📐 Propuesta — sin fases ejecutadas; R1/R2 funcionan de facto (evidencia en `plan.md`) y se formalizan en F1.

## Fase 1 — Contrato y core (R1–R4.3, R5.2)

- [ ] Formalizar R1/R2: JSDoc de `index`/`unique` en `CollectionField` (`packages/core/src/flexi/types.ts`) citando esta spec y las decisiones R2.2 (parcial no-vacío) / R2.3 (`disableUnique`).
- [ ] Tipo `CollectionIndex { fields: string[]; unique?: boolean }` + opción `indexes?: CollectionIndex[]` en Collection y Global (`packages/core/src/flexi/types.ts`).
- [ ] Validación R4.2 en `validateConfig` (`packages/core/src/flexi/config-helpers.ts`): `indexes` vacío, `fields` vacío, duplicados en un índice, campos inexistentes en el schema efectivo (top-level tras aplanar `group`).
- [ ] Warning R5.2 en `validateConfig`: campo dentro de `array`/`blocks` con `index`/`unique` → advertencia informativa (no error).
- [ ] Miembro opcional `ensureCompoundIndexes?(name, indexes)` en `DatabaseAdapter` + JSDoc con referencia a esta spec + unión `OptionalAdapterMethod` + capacidad `compoundIndexes` en el resolvedor (`packages/db/src/types.ts`, `capabilities.ts`).
- [ ] Invocación desde `ensureSchema` tras `ensureIndexes` para collections y globals, con warning de degradación si el adapter no declara el miembro (`packages/core/src/collections.ts:327,364`).
- [ ] Aserciones de contrato: `Equal` del nuevo miembro + capacidad en `packages/db/tests/adapter-contract.test.ts` / `capabilities.test.ts`.

### Archivos implicados

- `packages/core/src/flexi/types.ts` (`CollectionIndex`, `indexes?`, JSDoc de `index`/`unique`)
- `packages/core/src/flexi/config-helpers.ts` (R4.2 + R5.2)
- `packages/db/src/types.ts` + `capabilities.ts` (contrato + capacidad)
- `packages/core/src/collections.ts` (`ensureSchema`)

## Fase 2 — Postgres (R3, R4.4–R4.5)

- [ ] `ensureCompoundIndexes` en `postgresAdapter`: `CREATE [UNIQUE] INDEX IF NOT EXISTS` con nombre determinista `${table}_${fields.join('_')}_cidx` (truncado+hash estilo `orderableRank` si excede 63 chars).
- [ ] Defaults R3: índices de `createdAt`/`updatedAt` idempotentes en `ensureIndexes`.
- [ ] Tests unit (`packages/db/tests/`): introspección de `pg_indexes` (nombre, columnas, unicidad, idempotencia re-run) + defaults.

## Fase 3 — MongoDB (R3, R4.4–R4.5)

- [ ] `ensureCompoundIndexes` en `mongoAdapter`: `createIndex({ f1: 1, ... }, { unique, name })` con nombre determinista.
- [ ] Defaults R3: índices `createdAt`/`updatedAt` con nombre explícito no colisionable.
- [ ] Tests unit (`packages/db/tests/`): `collection.indexes()` (key, unique, name, idempotencia) + defaults.

## Fase 4 — Conformance y cierre (R4 conformance, docs, cross-refs)

- [ ] Check de compuestos + defaults en `runDatabaseConformance` (`packages/db/src/conformance.ts`) — `MemoryDatabase` registra el miembro como no-op; la corrida live Postgres/Mongo lo ejercita.
- [ ] Desviaciones R2.2/R5/R6 documentadas en `packages/db/README.md` (sección de índices).
- [ ] Consolidación del nuevo miembro en `../adapter-interface/` (patrón de su F4: unión + JSDoc + `Equal` ya hechos en F1; cita mutua) y referencia desde `../postgres-adapter/` / `../mongodb-adapter/`.
- [ ] Marcar el DoD de `spec.md` según evidencia y actualizar `plan.md`, `tasks.md` y `specs/README.md` en el mismo commit.

## Notas de verificación

- Los tests existentes de `index`/`unique` (single-field, parcial no-vacío, `disableUnique`) pasan a ser evidencia de R1/R2: `packages/db/tests/*` + `test/versions/versions-adapter.int.spec.ts`.
- Conformance: `pnpm test:db-conformance` (memory siempre; Postgres/Mongo live con `DATABASE_URL`/`MONGO_URI`).
- Contract: `pnpm --filter @flexicms/db typecheck` + `pnpm test:adapter-interface`.
