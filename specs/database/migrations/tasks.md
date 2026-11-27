# Tasks Migraciones — FlexiCMS

Checklist de ejecución. Ver `plan.md` para el enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-11-27
- **Estado:** ⚠️ Fases 1–3 completadas (formato `up`/`down` + `MigrateUpArgs`, CLI `flexicms` con los 7 comandos y tracking por batch; **warning de data-loss** con diff clasificado, re-verificación al aplicar y push confirmado, ahora con detección/conversión confirmada de cambios de tipo al guardar en dev — parity `pushDevSchema` — y script `flexicms` expuesto); F4 (flujo/prod) y F5 (cierre) pendientes.

## Fase 1 — Formato y tracking (R1)

- [x] `Migration` con `up`/`down`; `MigrateUpArgs`/`MigrateDownArgs` con `flexicms`, `req` y `db`/`session` según adapter — `packages/db/src/migrate.ts`; primitivo `revertMigrations` (orden inverso, `down` en transacción + borrado de tracking) para `migrate:down`/`reset`/`refresh` de F2. El binding real Local API↔transacción de R1.2 queda tipado aquí y llega con `req.transactionID` (`specs/database/transactions/`).
- [x] Cargar migraciones desde `migrationDir` además del array en memoria — `loadMigrations` (orden por nombre de archivo, error explícito si falta `up` o `down` no es función, `.d.ts` omitido) + mezcla array/directorio ordenada con error de duplicados.
- [x] Cablear `migrationDir` en `PostgresAdapterOptions` y `MongoAdapterOptions`, con búsqueda en ubicaciones comunes — atributo del contrato `DatabaseAdapter.migrationDir` (patrón R1.3, junto a `nativeGeo`); `resolveMigrationDir`: explícito → `src/migrations` → `migrations` → `dist/migrations`; explícito inexistente = error explícito.
- [x] Naming por timestamp en create y nombre opcional — `migrationTimestamp` (`YYYY_MM_DD_HHMMSS`, orden lexicográfico = cronológico) + `generateMigrationName` (slug normalizado); el comando `migrate:create` que lo consume llega en F2.
- [x] Tests unitarios de carga, orden y tracking en `_flexicms_migrations` — `packages/db/tests/migrations.test.ts` (23 tests: args de `up`, carga desde archivos reales `.mjs`, resolución de directorio con precedencia, wiring de ambos adapters, orden/mezcla, reversión end-to-end); `pnpm test:adapter-interface` (47 tests) y `pnpm --filter @flexicms/db typecheck` en verde.

## Fase 2 — CLI de comandos (R2)

- [x] `flexicms migrate` (pendientes en orden, abort al fallo) — `packages/cli` (`runMigrateCLI`), tie-in `pnpm --dir templates/basic flexicms` verificado; errores de `up`/`down` enriquecidos con el nombre de la migración (`packages/db/src/migrate.ts`).
- [x] `flexicms migrate:create [nombre]` con `--skip-empty` y `--force-accept-warning` — plantilla `up`/`down` con naming por timestamp (R1.4); flags parseados, su efecto completo (diff) llega en F3/F4.
- [x] `flexicms migrate:status` (tabla aplicadas/pendientes) — `buildMigrationStatus` + render; batch por fila.
- [x] `flexicms migrate:down` (último batch), `migrate:refresh`, `migrate:reset` y `migrate:fresh` — tracking `batch` en `_flexicms_migrations` (legacy = batch 0); `fresh` dropea entidades de la config con gates `dropTable`/versions.
- [x] Tests de comandos contra Postgres (live) y Mongo (condicional `MONGO_URI`) — `packages/cli/tests/cli.test.ts` (20 unit con adapter fake) y `test/migrations/migrate-cli.int.spec.ts` (PostgreSQL live verde sobre base desechable; Mongo `skipIf` sin `MONGO_URI`); `pnpm test:cli`, `pnpm test:adapter-interface` (51), `pnpm test:migrations`.

## Fase 3 — Warning de data-loss (R4)

- [x] Módulo de diff de esquema config ↔ DB reutilizable por `migrate:create` y `push` — `packages/db/src/schema-diff.ts` (export `@flexicms/db/schema-diff`): `classifySchemaChanges`, `dropColumnCandidates`, `formatDataLossWarning`, `confirmDataLoss` + TTY helpers. Push ya lo consume; el diff completo de `migrate:create` se cablea en F4.
- [x] Clasificación de cambios destructivos (drop de columna/colección, cambio de tipo incompatible, `localized` ↔ simple) con conteo de filas/documentos — dropColumn/typeChange cuentan filas **con datos** (`count` + `exists`); dropTable cuenta todos los documentos; tabla inexistente = 0 filas.
- [x] Confirmación: prompt `y/N` con TTY, `--accept-data-loss` en CI, abort sin TTY y sin flag — `confirmDataLoss` (warning siempre impreso antes de aceptar); CLI: flag `--accept-data-loss`; push: env `FLEXICMS_ACCEPT_DATA_LOSS`; el runner aborta con error explícito nombrando la migración.
- [x] Re-verificación de destructivos al aplicar la migración — export declarativo `destructive` en el archivo (validado por `loadMigrations`); `runMigrations`/`revertMigrations` reclasifican contra el estado real de la DB y confirman antes de `up`/`down` (R4.1).
- [x] Refactor de `ensureSchema` (push) para clasificar y confirmar antes de dropear — `syncColumns` (`packages/core/src/collections.ts`): candidatos → clasificación → confirmación; sin confirmar retiene columnas con log alto y la sync no destructiva continúa.
- [x] **Cambio de tipo incompatible en el push de dev, con conversión al aceptar (R4.4/R4.5, parity con `pushDevSchema` de Payload):** al guardar la config/collections, el dev server corre el push en el momento y detecta `localized` ↔ simple (caso nominal) y cualquier otro cambio de tipo contra la DB real. `listColumns` introspecciona con tipos (canon `canonicalPgColumn` en Postgres: `timestamp with time zone` ↔ `TIMESTAMPTZ`, `ARRAY`+`udt_name` ↔ `TEXT[]`/`DOUBLE PRECISION[]`, sin falsos positivos) y la nueva capacidad `columnTypeOf` expone el vocabulario del adapter; `typeChangeCandidates` (`schema-diff.ts`) emite los candidatos; `syncColumnTypeChanges` (`syncColumns`) clasifica con conteo, confirma (`y/N` TTY / `FLEXICMS_ACCEPT_DATA_LOSS`) y al aceptar convierte (drop + `ensureColumns` recrea con el tipo nuevo); sin confirmar retiene con log alto indicando `flexicms migrate:create` + `migrate`. Trigger: `watchFlexicmsConfig` → `ensureSchema` en dev (guard `NODE_ENV !== 'production'` y opt-out `FLEXICMS_DB_PUSH=0`). Script `flexicms` expuesto (raíz + `templates/basic`). Evidencia: `test/core/unit/schema-push-warning.unit.spec.ts` (4 tests push por tipo + 2 de trigger/exposición), `packages/db/tests/schema-diff.test.ts` (`typeChangeCandidates`, 3), `packages/db/tests/{capabilities,adapter-contract}.test.ts` (capacidad `columnTypeOf`), verificación live contra `templates/basic` con `localization` activada (solo `title`/`_status` de `pages` como candidatos reales, 0 falsos positivos, 2026-11-27).
- [x] Tests R4.5: sin datos, con datos y conteo, `localized` ida/vuelta, borrado de colección con documentos, CI con/sin flag — `packages/db/tests/schema-diff.test.ts` (11), `packages/db/tests/migrations.test.ts` F3 (8), `test/core/unit/schema-push-warning.unit.spec.ts` (3), `packages/cli/tests/cli.test.ts` (flag), `test/migrations/migrate-cli.int.spec.ts` (PostgreSQL live: abort sin flag con columna intacta y apply con flag).

## Fase 4 — Flujo push vs migraciones y prod (R3, R5)

- [ ] Una transacción por migración con rollback al fallo; aviso en modo degradado (transacciones off / Mongo sin replica set).
- [ ] `migrate:create` generando DDL (Postgres) y plantilla de transformación (Mongo).
- [ ] Warning anti-mix push/migraciones sobre la misma DB.
- [ ] `prodMigrations` en ambos adapters, solo producción, durante la inicialización.
- [ ] Documentar workflow CI (`flexicms migrate && build`) y gotchas por entorno (R6).

## Fase 5 — Verificación y cierre

- [ ] Suites específicas en verde; `pnpm typecheck` de `@flexicms/db` y dependientes.
- [ ] Referencias cruzadas actualizadas: `postgres-adapter` R3, `mongodb-adapter`, `configuration/localization` R5.5.
- [ ] Marcar el DoD de `spec.md` según evidencia y actualizar `plan.md`, `tasks.md` y `specs/README.md` en el mismo commit.
