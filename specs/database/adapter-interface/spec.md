# Spec Interface de Adapter — FlexiCMS

- **Referencia:** `specs/README.md`; **spec nativa de FlexiCMS** (sin doc de Payload equivalente; `docs/database/overview.mdx` es contexto conceptual: "bring your own database" vía Database Adapter). Fuente del contrato: `packages/db/src/types.ts`.
- **Ámbito:** `DatabaseAdapter` como contrato público y estable para adapters de FlexiCMS: métodos obligatorios/opcionales y sus garantías, registro en `defineConfig().db`, flags de capacidad y suite de conformance para adapters custom (MySQL, SQLite, u otros).
- **Última actualización:** 2026-12-11
- **Estado:** ✅ F1–F4 completadas: contrato `DatabaseAdapter` documentado R1/R2 (JSDoc en `packages/db/src/types.ts`), resolvedor único de capacidades + validación en `defineConfig` (F2), suite de conformance exportada `@flexicms/db/conformance` — **live en verde 2026-12-11**: memory 17/17, Postgres 18/18, Mongo 18/18 (ids portables por run + hook `newId`) — y F4 docs: doc del paquete `packages/db/README.md` (ejemplo mínimo de adapter custom, R4.3) + referencias cruzadas desde las cuatro specs del bloque y consolidación de los miembros añadidos fuera de fase. Bloque de interface cerrado.
- **Depende de:** `@flexicms/db` (`src/types.ts`, `src/postgres.ts`, `src/mongo.ts`), `defineConfig()` de `@flexicms/core`.

## Requisitos

### R1 — Contrato de métodos

- **R1.1 — Obligatorios:** `tableExists`, `createTable`, `ensureColumns`, `ensureIndexes`, `list`, `get`, `count`, `create`, `update`, `delete`. Sin ellos el adapter no es conforme y la inicialización falla con error explícito.
- **R1.2 — Opcionales con degradación explícita:** `dropTable`, `listColumns`, `dropColumn`, `migrateTimestamps`, `distinct` (la operación falla si se invoca sin soporte), `transaction` (sin atomicidad), `ensureVersionStore`/`getVersionsTableName` (sin versions), `geoCandidates`, `dropDatabase`, `ensureCompoundIndexes` (warning informativo al inicializar; spec `../indexes/` R4.3).
- **R1.3 — Capacidad declarada, no inferida:** `nativeGeo?: boolean` — el core consulta la flag para elegir entre geo nativo del adapter y reescritura en memoria. Nuevas capacidades se declaran como flags/métodos opcionales, nunca por chequeo de `typeof` disperso en el core.

### R2 — Garantías semánticas

Un adapter conforme garantiza:

- **R2.1** Traducción completa de `Where` (`and`/`or` anidados + operadores de `queries/where-operators`) al motor; los no soportados fallan con error explícito, no en silencio.
- **R2.2** `id: string | number` como identidad pública (independiente de la clave física, p. ej. `_id` en Mongo) y `createdAt`/`updatedAt` gestionados por el adapter en create/update.
- **R2.3** Geo: storage y operadores según `nativeGeo` (GeoJSON + `2dsphere` nativo, o candidatos bbox para la reescritura del core).
- **R2.4** Versions: envelopes dedicados con el naming de `getVersionsTableName` y los índices de `ensureVersionStore`.
- **R2.5** `select`/`populate` con la proyección de `queries/select` (por nivel, include/exclude).

### R3 — Registro y factoría

- **R3.1** Un adapter se registra vía `db` en `defineConfig()`; la función factoría (patrón de `postgresAdapter`/`mongoAdapter`) recibe sus opciones específicas y devuelve `DatabaseAdapter` — las opciones específicas NO forman parte de la interface genérica (decisión R17 de `postgres-adapter`).
- **R3.2** El core depende solo de la interface; ningún import directo de un adapter concreto en las operaciones.
- **R3.3** La inicialización valida el adapter y reporta qué capacidades opcionales faltan (log informativo, no fallo).

### R4 — Conformance

- **R4.1** Suite de conformance ejecutable contra cualquier adapter (patrón de `test:uploads:conformance`): CRUD, where-operators, sort/limit/offset, select/populate, distinct (si declara soporte), geo (según `nativeGeo`), versiones (si las soporta) y transacciones (si las soporta).
- **R4.2** Postgres y MongoDB corren la suite en CI; un adapter custom puede ejecutarla contra su propio motor para auto-verificarse.
- **R4.3** La documentación del contrato incluye un ejemplo mínimo de adapter custom y la lista de garantías R2.

## Definition of Done

- [x] `DatabaseAdapter` documentado como contrato público: obligatorios/opcionales/flags (R1) con JSDoc en `packages/db/src/types.ts` alineada con esta spec. — Fase 1: JSDoc por método con referencias R1.1/R1.2/R1.3 + garantías R2; firmas verificadas por `packages/db/tests/adapter-contract.test.ts` (`pnpm --filter @flexicms/db typecheck` en verde).
- [x] Guarantees R2 verificadas por la suite de conformance para Postgres y MongoDB. — Fase 3 (2026-12-11) + **corrida live (2026-12-11): memory 17/17, Postgres 18/18, Mongo 18/18** (`pnpm test:db-conformance`, `DATABASE_URL` + `MONGO_URI` rs0). La pasada live corrigió la suite: ids portables (UUIDs generados por run — los hardcodeados `'conf-1'`/`'seed-a'` no son válidos para columnas `uuid` de Postgres) con hook opcional `newId` en `DatabaseConformanceFixture` para adapters serial/numéricos, y geo `intersects` con un Polygon que contiene los puntos (la LineString original pasaba a kilómetros de ellos). Fixes del adapter Mongo exigidos por la corrida: `../mongodb-adapter/` F6.
- [x] Validación de adapter en `defineConfig()` con reporte de capacidades (R3.3). — Fase 2: `packages/core/src/flexi/index.ts` (error explícito con la lista de obligatorios ausentes) + `reportAdapterCapabilities` desde `ensureSchema`; tests `packages/db/tests/{adapter-validation,capabilities}.test.ts` (`pnpm test:adapter-interface`).
- [x] Suite de conformance exportada/reutilizable (R4.1/R4.2) y docs con ejemplo mínimo de adapter custom (R4.3). — R4.1/R4.2 cerrados en Fase 3 (2026-12-11): `@flexicms/db/conformance` + int spec `pnpm test:db-conformance`; R4.3 cerrado en Fase 4 (2026-12-11): doc del paquete `packages/db/README.md` (contrato R1/R2 + ejemplo mínimo de factoría custom con registro en `defineConfig()` + auto-verificación con `runDatabaseConformance`).
- [x] Referencias cruzadas desde `migrations/`, `transactions/`, `postgres-adapter/`, `mongodb-adapter/` e `indexes/` hacia este contrato. — Fase 4 (2026-12-11): las cinco specs referencian `../adapter-interface/` en su línea "Depende de" — `migrations/`, `transactions/`, `mongodb-adapter/` e `indexes/` desde sus fases respectivas; `postgres-adapter/` añadida en su cierre (2026-12-11). Los miembros introducidos fuera de fase por esas specs (migrations F4 `prodMigrations`, transactions F1 `beginTransaction`/`commitTransaction`/`rollbackTransaction`/`transactionAdapter`, mongodb-adapter F2–F4 `registerDirectAccessNames`/handles/`dropDatabase`/`bulkOperationsSingleTransaction`/`ListOptions.locale`, indexes F1 `ensureCompoundIndexes` + capacidad `compoundIndexes`) quedan consolidados como parte del contrato en `packages/db/src/types.ts` (unions `OptionalAdapterMethod`/`OptionalAdapterMember`, JSDoc con referencia a cada spec) y verificados por `packages/db/tests/adapter-contract.test.ts`.
