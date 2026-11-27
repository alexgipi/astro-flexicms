# Plan Migraciones — FlexiCMS

Análisis de brechas frente al contrato de `spec.md` y enfoque propuesto.

- **Última actualización:** 2026-11-27
- **Estado:** ⚠️ Fases 1–3 completadas (formato `up`/`down` + `MigrateUpArgs`, CLI `flexicms` con los 7 comandos y tracking por batch; **warning de data-loss** con diff clasificado, re-verificación al aplicar y push confirmado); F4 (flujo/prod) y F5 (cierre) pendientes.

## Estado actual (brechas)

- ~~`packages/db/src/migrate.ts`: `Migration` solo define `up` (sin `down`), `runMigrations()` ejecuta en orden con tracking en `_flexicms_migrations` y envuelve cada migración en `adapter.transaction` si existe.~~ Cerrado en Fase 1 (el formato nuevo mantiene el tracking y la transaccionalidad ya existentes).
- ~~`migrationDir` existe en `MigrationOptions` pero no está cableado en `PostgresAdapterOptions`/`MongoAdapterOptions` (pendiente R3 de `postgres-adapter`).~~ Cerrado en Fase 1 (pendiente G1 de postgres-adapter).
- ~~`MigrateUpArgs` no existe: los scripts manuales usan `DatabaseAdapter` directo.~~ Cerrado en Fase 1.
- ~~No hay CLI, ni `migrate:create` con diff de esquema, ni `status/down/refresh/reset/fresh`, ni `prodMigrations`.~~ Cerrado en Fase 2, salvo el diff de esquema de create (F3/F4) y `prodMigrations` + warning anti-mix (F4).
- ~~`push` de Postgres dropea columnas obsoletas **en silencio** vía `syncColumns`...~~ Cerrado en Fase 3: clasifica, confirma y retiene con log alto si no hay confirmación.
- No existe generación de migraciones: las actuales son scripts manuales en `packages/db/scripts/migrate-*.ts` invocados con tsx (`pnpm db:migrate-*`), sin diff automático config ↔ DB; el DDL generado por `migrate:create` (Postgres) y la plantilla de transformación (Mongo) llegan en F4.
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

## Fase 2 (2026-11-27) — implementado y decisiones

- **Hogar del CLI: paquete nuevo `@flexicms/cli`** (`packages/cli`, TS-source como sus hermanos). Necesita core (config/instancia/sesiones) y db (runner), y es la casa futura de comandos no-migrate; meterlo en `@flexicms/db` o en core crearía dependencias raras. Superficie programática testeable (`runMigrateCLI(argv, options)` → código de salida, IO inyectable) y entry de proceso mínimo (`src/cli.ts` con `process.exit` para cortar pools/sesiones del adapter).
- **Tie-in sin `bin` publicado (R2 "sin instalación global"):** los packages FlexiCMS hoy son TS-source consumidos vía tsx/Astro, así que el tie-in es el script de la app — `"flexicms": "tsx node_modules/@flexicms/cli/src/cli.ts"` cableado en `templates/basic` (+ dep `@flexicms/cli`); `create-flexicms-app` reemplaza versiones workspace de cualquier `@flexicms/*` genéricamente (su spec de reemplazo cubre la dep nueva). Un `bin` real llega con la historia de publicación.
- **Batches (R2.4):** `_flexicms_migrations` gana `batch` (`ensureColumns` idempotente sobre tablas legacy); `runMigrations` asigna batch correlativo por pasada y no consume batch en pasadas vacías; helpers `listAppliedEntries`/`lastAppliedBatch`/`appliedInBatch`; filas legacy sin batch cuentan como batch 0. `migrate:down` = revertir `appliedInBatch(lastAppliedBatch)`.
- **Errores con nombre (R2.1):** fallos de `up`/`down` se relanzan enriquecidos con el nombre de la migración (+`cause`); el CLI los imprime y sale 1.
- **`migrate:create` en esta fase:** plantilla `up`/`down` con `MigrateUpArgs` desde `@flexicms/db`; directorio explícito → ubicaciones comunes → default `src/migrations` creado si no existe. `--skip-empty`/`--force-accept-warning` parseados; su efecto completo depende del diff (F3/F4) y así lo anuncia el propio comando.
- **`migrate:fresh` (R2.7):** dropea las entidades de la config dada — colecciones/globals, sus stores de versions si los declara, `flexicms_sessions` solo si la config usa sesiones (mismo criterio que `ensureSchema`), tracking — con gates de capacidad `dropTable`/versions (error explícito sin ellos); luego re-aplica todo en un batch nuevo. Dropear solo lo de la config evita destruir entidades ajenas cuando la DB compartida tiene más.
- **Aislamiento de los tests live:** el tracking tiene nombre fijo, así que `test/migrations/migrate-cli.int.spec.ts` corre sobre una base de datos desechable (`CREATE`/`DROP DATABASE` en Postgres; `dropDatabase` en Mongo, condicional `MONGO_URI`). Hallazgo operativo: el pool interno del adapter debe cerrar solo antes del DROP (`allowExitOnIdle` + idle corto en la config del pool) — `pg_terminate_backend` sobre una conexión viva dispara un `error` no manejado en el worker de vitest.
- **Verificación:** `pnpm test:cli` (20), `pnpm test:adapter-interface` (51), `pnpm test:migrations` (PostgreSQL live verde; Mongo skip sin `MONGO_URI`), `pnpm --dir templates/basic typecheck`, tie-in `pnpm --dir templates/basic flexicms --help|migrate:status`, `pnpm --filter create-flexicms-app test`. `pnpm typecheck` raíz mantiene los 11 preexistentes, sin añadir.

## Fase 3 (2026-11-27) — implementado y decisiones

- **Módulo único, dos consumidores:** `packages/db/src/schema-diff.ts` (export `@flexicms/db/schema-diff`, subpath para no arrastrar drivers). `classifySchemaChanges` verifica los candidatos contra la DB: dropColumn/typeChange cuentan filas **con datos** en la columna (`count` + operador `exists`, el criterio "sin datos (0 filas) no hay prompt" de R4.2 sale gratis); dropTable cuenta todos los documentos; tabla inexistente → 0. El push (core) y el runner de migraciones lo consumen ya; `migrate:create` lo consumirá en F4 para el diff completo.
- **Re-verificación al aplicar (R4.1):** una migración es código arbitrario, así que el intento destructivo se **declara** — `export const destructive: SchemaChange[]` en el archivo, validado por `loadMigrations` (kinds + claves requeridas, error explícito). `runMigrations`/`revertMigrations` reclasifican esas declaraciones contra el estado **actual** de la DB y exigen confirmación antes de `up`/`down`; sin confirmar abortan con error nombrando la migración. Las migraciones generadas (F4) rellenarán la declaración desde el diff.
- **Confirmación (R4.3):** `confirmDataLoss` imprime siempre el warning (`DATA LOSS WARNING: Possible data loss detected` + tabla/campo/conteo, texto de R4.2/R4.4) y acepta por (a) `--accept-data-loss` (CLI) / `FLEXICMS_ACCEPT_DATA_LOSS` (push: el dev server no recibe flags), (b) prompt `y/N` con TTY (`Accept warnings and <action>? (y/N)`), o aborta (non-interactive/declined). El prompt real (`ttyConfirm`, readline) solo se inyecta con `isInteractiveTTY()`; su mecánica se verifica con prompt spy en tests.
- **Push refactorizado (R4.4):** `syncColumns` ya no dropea en silencio — `dropColumnCandidates` → clasificar → confirmar. Sin confirmación **retiene** las columnas con log alto (el dev server sigue arrancando; la sync no destructiva continúa) en lugar de abortar el boot: "abortar" aplica a la aplicación de los destructivos, no al servidor. 0 filas → dropea sin prompt.
- **CLI:** flag `--accept-data-loss` en `migrate|down|refresh|reset|fresh`; el warning se enruta por el `io` del CLI (canal único).
- **`localized` ↔ simple (R4.1/R4.5):** cubierto como `typeChange` con `reason` ("caso nominal, no especial"): clasificación con conteo + warning en ambas direcciones, testeado con datos con forma localized. La emisión automática de estos entries desde la config llega cuando `configuration/localization` implemente el campo (frente paralelo acordado); `migrate:create` (F4) los generará entonces.
- **Cambio de tipo incompatible en push:** hoy `ensureColumns` no altera tipos existentes, así que el push no puede destruir por tipo todavía; la clasificación está lista para cuando el adapter gane ALTER (postgres-adapter).
- **Tests (R4.5 completo):** `packages/db/tests/schema-diff.test.ts` (11), `migrations.test.ts` +8 (abort/declined/accept/0-rows/dropTable/localized ida-vuelta/revert re-verifica/validación de declaraciones), `test/core/unit/schema-push-warning.unit.spec.ts` (3, con `MemoryDatabase`), CLI flag (CI con/sin), y live PostgreSQL: abort sin flag con la columna intacta + apply con flag y columna dropeada de verdad.
- **Preexistentes verificados contra HEAD (stash):** el suite completo (`pnpm --filter flexicms-test-suite test`) tiene 5 fallos en 4 archivos que existen sin esta fase (trash/versions gate + 3 specs SSR); con F3 hay +3 tests en verde y ningún fallo nuevo.

## Decisiones y riesgos

- El warning de data-loss se define **una vez** aquí y lo referencian `postgres-adapter`, `mongodb-adapter` y `configuration/localization` (conversión `localized`). Los tres adapters no duplican lógica.
- Doble verificación (al generar y al aplicar): obligatoria; el estado de la DB puede cambiar entre ambos momentos.
- El diff de esquema necesita el estado objetivo derivado de la config y el estado real de la DB (`listColumns`/`count` en Postgres; inspección de documentos en Mongo). `ensureSchema` actual dropea sin contar: se refactoriza para clasificar cambios antes de aplicar.
- En Mongo el diff de "esquema" es aproximado (documentos flexibles): se detecta sobre el primer documento o validadores `$jsonSchema`; el conteo de afectados es la señal fiable.
- Los scripts manuales existentes (`pnpm db:migrate-*`) siguen operativos; el CLI nuevo los complementa y a medio plazo los reemplaza.
