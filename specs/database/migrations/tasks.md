# Tasks Migraciones — FlexiCMS

Checklist de ejecución. Ver `plan.md` para el enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-11-27
- **Estado:** ⚠️ Fases 1–2 completadas (formato `up`/`down` + `MigrateUpArgs`, carga desde `migrationDir`, naming por timestamp; CLI `flexicms` con los 7 comandos y tracking por batch); F3 (warning de data-loss), F4 (flujo/prod) y F5 (cierre) pendientes.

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

- [ ] Módulo de diff de esquema config ↔ DB reutilizable por `migrate:create` y `push`.
- [ ] Clasificación de cambios destructivos (drop de columna/colección, cambio de tipo incompatible, `localized` ↔ simple) con conteo de filas/documentos.
- [ ] Confirmación: prompt `y/N` con TTY, `--accept-data-loss` en CI, abort sin TTY y sin flag.
- [ ] Re-verificación de destructivos al aplicar la migración.
- [ ] Refactor de `ensureSchema` (push) para clasificar y confirmar antes de dropear.
- [ ] Tests R4.5: sin datos, con datos y conteo, `localized` ida/vuelta, borrado de colección con documentos, CI con/sin flag.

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
