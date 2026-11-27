# Plan Migraciones — FlexiCMS

Análisis de brechas frente al contrato de `spec.md` y enfoque propuesto.

- **Última actualización:** 2026-11-27
- **Estado:** ⚠️ Fase 1 completada (formato `up`/`down` + `MigrateUpArgs`/`MigrateDownArgs`, carga desde `migrationDir` cableado en ambos adapters, naming por timestamp); F2 (CLI), F3 (warning de data-loss), F4 (flujo/prod) y F5 (cierre) pendientes.

## Estado actual (brechas)

- ~~`packages/db/src/migrate.ts`: `Migration` solo define `up` (sin `down`), `runMigrations()` ejecuta en orden con tracking en `_flexicms_migrations` y envuelve cada migración en `adapter.transaction` si existe.~~ Cerrado en Fase 1 (el formato nuevo mantiene el tracking y la transaccionalidad ya existentes).
- ~~`migrationDir` existe en `MigrationOptions` pero no está cableado en `PostgresAdapterOptions`/`MongoAdapterOptions` (pendiente R3 de `postgres-adapter`).~~ Cerrado en Fase 1 (pendiente G1 de postgres-adapter).
- ~~`MigrateUpArgs` no existe: los scripts manuales usan `DatabaseAdapter` directo.~~ Cerrado en Fase 1.
- No hay CLI, ni `migrate:create` con diff de esquema, ni `status/down/refresh/reset/fresh`, ni `prodMigrations`.
- No existe generación de migraciones: las actuales son scripts manuales en `packages/db/scripts/migrate-*.ts` invocados con tsx (`pnpm db:migrate-*`), sin diff automático config ↔ DB.
- `push` de Postgres dropea columnas obsoletas **en silencio** vía `syncColumns`, llamado por `ensureSchema()` — ambas en `packages/core/src/collections.ts` (el adapter solo registra `listColumns`/`dropColumn` cuando `push` está activo): no hay detección ni warning de data-loss. Tampoco en migraciones.
- El adapter Mongo no genera DDL (colecciones flexibles): el "diff" de migraciones es transformación de documentos, igual que la doc de Payload.

## Enfoque propuesto

1. **Fase 1 — Formato y tracking:** `Migration` con `up`/`down`; `MigrateUpArgs`/`MigrateDownArgs` (`flexicms`, `req`, `db`/`session` según adapter); `migrationDir` cableado en ambos adapters con búsqueda en ubicaciones comunes; cargar migraciones desde directorio además del array actual.
2. **Fase 2 — CLI de comandos:** superficie `flexicms migrate|create|status|down|refresh|reset|fresh` sobre `runMigrations()`/nuevo runner con batches; `--skip-empty` y `--force-accept-warning` en create; estado aplicadas/pendientes desde `_flexicms_migrations`.
3. **Fase 3 — Warning de data-loss (R4):** módulo de diff de esquema (config → estado objetivo) reutilizable por `migrate:create` y `push`; clasificación de cambios destructivos con conteo de filas/documentos (`count`); capa de confirmación con prompt TTY / `--accept-data-loss` / abort en no interactivo. Re-verificación al aplicar.
4. **Fase 4 — Flujo y prod:** `migrate:create` emitiendo DDL/datos al archivo (Postgres) y plantilla de transformación (Mongo); warning anti-mix push/migraciones; `prodMigrations` en ambos adapters (solo producción, en inicialización).
5. **Fase 5 — Verificación:** suites para comandos (Postgres live; Mongo condicional), transaccionalidad por migración, y casos R4.5; cierre del DoD y actualización de `specs/README.md`, `postgres-adapter` (R3) y `configuration/localization` (R5.5).

## Fase 1 (2026-11-27) — implementado y decisiones

- **Formato:** `Migration` con `up`/`down` recibiendo `MigrateUpArgs`/`MigrateDownArgs` (`{ flexicms, req, db, session? }`) en `packages/db/src/migrate.ts`; `db` es el adapter acotado a la transacción (Postgres) y `session` queda tipado para Mongo (sin `transaction` hoy). Sin consumidores externos de la firma anterior (solo los tests del paquete, actualizados; los scripts manuales no usan `runMigrations`).
- **`migrationDir` como atributo del contrato:** las options se consumen en la factoría, así que el canal es el propio adapter — `DatabaseAdapter.migrationDir?: string` (patrón R1.3 junto a `nativeGeo`), fijado por `postgresAdapter`/`mongoAdapter` desde sus options. `OptionalAdapterMember` ampliado y aserción de tipo añadida en `packages/db/tests/adapter-contract.test.ts`.
- **Resolución (R1.3):** `resolveMigrationDir` — explícito (inexistente = error) → `src/migrations` → `migrations` → `dist/migrations` → `null` (solo array en memoria).
- **Carga:** `loadMigrations` importa `.ts`/`.js` ordenados por nombre (`.d.ts` omitido), valida exports `up`/`down` con error explícito y deriva el nombre del archivo; `runMigrations`/`revertMigrations` mezclan array + directorio ordenado por nombre, con error de duplicados.
- **Reversión:** primitivo `revertMigrations(options, names)` — orden inverso, `down` + borrado de tracking (por `name` → `id` pública de la fila) dentro de una transacción cuando el adapter la soporta; ignora no-aplicadas y falla explícito sin `down`. La selección de batch la hará el runner de F2.
- **Referencia mínima:** sin `MigrationOptions.flexicms`, los args reciben `{} as FlexiCms` (mismo patrón de referencia mínima que `buildHookRequest`); el CLI de F2 pasará `getFlexicms({ config })`.
- **Binding Local API↔transacción (R1.2):** los args ya exponen `flexicms`/`req`, pero las llamadas a la Local API se unen a la transacción cuando llegue `req.transactionID` (`specs/database/transactions/`); documentado en el JSDoc de `MigrateUpArgs`.
- **Preexistentes verificados contra HEAD (stash):** `pnpm typecheck` raíz tiene 11 errores ajenos a esta spec (10 × `packages/create-flexicms-app/dist/**` con `label`→`labels` stale, 1 × aridad en `test/astro/config-hot-reload.spec.ts`).

## Decisiones y riesgos

- El warning de data-loss se define **una vez** aquí y lo referencian `postgres-adapter`, `mongodb-adapter` y `configuration/localization` (conversión `localized`). Los tres adapters no duplican lógica.
- Doble verificación (al generar y al aplicar): obligatoria; el estado de la DB puede cambiar entre ambos momentos.
- El diff de esquema necesita el estado objetivo derivado de la config y el estado real de la DB (`listColumns`/`count` en Postgres; inspección de documentos en Mongo). `ensureSchema` actual dropea sin contar: se refactoriza para clasificar cambios antes de aplicar.
- En Mongo el diff de "esquema" es aproximado (documentos flexibles): se detecta sobre el primer documento o validadores `$jsonSchema`; el conteo de afectados es la señal fiable.
- Los scripts manuales existentes (`pnpm db:migrate-*`) siguen operativos; el CLI nuevo los complementa y a medio plazo los reemplaza.
