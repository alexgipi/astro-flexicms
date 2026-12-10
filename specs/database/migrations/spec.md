# Spec Migraciones — FlexiCMS

- **Referencia:** `specs/README.md`; documentación de referencia `docs/database/migrations.mdx` (Payload como inspiración; su contrato se adopta con las desviaciones de esta spec).
- **Ámbito:** sistema de migraciones de esquema y datos de FlexiCMS: archivo de migración (`up`/`down`), comandos CLI completos, directorio de migraciones, una transacción por migración, flujo push vs migraciones, `prodMigrations`, workflows por entorno y el **warning de pérdida de datos** ante cambios destructivos de esquema (agnóstico del adapter: Postgres y MongoDB).
- **Última actualización:** 2026-12-10
- **Estado:** ✅ Fases 1–5 completadas: formato `up`/`down` con `MigrateUpArgs`/`MigrateDownArgs`, carga desde `migrationDir`, naming por timestamp, CLI `flexicms` con los 7 comandos + tracking por batch, **warning de data-loss** (diff clasificado con conteo, re-verificación declarativa al aplicar, push confirmado con conversión `localized` ↔ simple) y, con F4, el flujo completo: `migrate:create` con diff config ↔ DB (snapshot de campos, DDL vía adapter en Postgres, plantilla de transformación sin introspección), transacción por migración con aviso de modo degradado (R3), warning anti-mix push/migraciones (R5.2, marker `_flexicms_meta`), `prodMigrations` solo-producción al inicializar (R5.4) y workflows por entorno documentados (R6, `workflows.md`). Evidencia: `packages/db/tests/{migrations,schema-diff}.test.ts`, `packages/cli/tests/cli.test.ts`, `test/core/unit/schema-push-warning.unit.spec.ts` y `test/migrations/migrate-cli.int.spec.ts` (PostgreSQL live, Mongo condicional `MONGO_URI`).
- **Depende de:** interface `DatabaseAdapter` (`packages/db/src/types.ts`, ver `../adapter-interface/`), `packages/db/src/migrate.ts`, `../transactions/` (transacción por migración), `../postgres-adapter/` (push/`ensureSchema`), `../../configuration/localization/` (caso nominal del warning: `localized`).

## Desviaciones frente a la doc de Payload

1. **Sin SQLite.** FlexiCMS solo soporta Postgres y MongoDB; las notas de SQLite de la doc quedan fuera de alcance.
2. El tracking de migraciones vive en `_flexicms_migrations` (tabla existente), no en una tabla `migrations` propia de Payload.
3. El `push` de Postgres se implementa con `ensureSchema()` propia (ver `../postgres-adapter/`), no con drizzle-kit push; el contrato del workflow (auto-sync en dev, aviso anti-mix) es el mismo.

## Requisitos

### R1 — Archivo de migración

- **R1.1** Una migración es un archivo TypeScript en el directorio de migraciones con dos exports: `up`, que se ejecuta al aplicar, y `down`, que revierte los cambios si la migración falla:

```ts
import { type MigrateUpArgs, type MigrateDownArgs } from 'flexicms/db'

export async function up({ flexicms, req }: MigrateUpArgs): Promise<void> {
  // cambios sobre la base de datos; `flexicms` da acceso a la Local API
}

export async function down({ flexicms, req }: MigrateDownArgs): Promise<void> {
  // revertir lo hecho en `up`
}
```

- **R1.2** `MigrateUpArgs`/`MigrateDownArgs` exponen `flexicms` y `req`; las llamadas a la Local API pasando `req` quedan dentro de la transacción de la migración. Además dan acceso directo al adapter, adaptado por motor: `db` (conección/consulta directa) en Postgres y `session` (sesión de cliente) en MongoDB.
- **R1.3** Por defecto las migraciones se guardan en `./src/migrations`; `migrationDir` (opción de cada adapter, cableada en `PostgresAdapterOptions` y `MongoAdapterOptions`) permite sobreescribirla. Si no se especifica, FlexiCMS busca en ubicaciones comunes (`./src/migrations`, `./migrations`, `./dist/migrations`, …).
- **R1.4** `migrate:create` nombra por defecto con timestamp; acepta un nombre opcional.

### R2 — Comandos

Todos los comandos son accesibles vía el CLI de FlexiCMS (tie-in estilo `pnpm flexicms <comando>`), sin instalación global:

- **R2.1 `migrate`** — ejecuta las migraciones no aplicadas, en orden de creación; el fallo de una aborta el proceso y deja constancia.
- **R2.2 `migrate:create [nombre]`** — genera el archivo de migración en el directorio: hace diff del estado previo (migraciones existentes) al estado de la config y escribe los cambios DDL/datos necesarios. No la ejecuta. Flags: `--skip-empty` (en CI: sin prompt de "sin cambios, ¿crear migración en blanco?") y `--force-accept-warning` (crea una migración en blanco aunque no haya cambios, aceptando prompts).
- **R2.3 `migrate:status`** — tabla con migraciones aplicadas y pendientes.
- **R2.4 `migrate:down`** — revierte el último batch de migraciones.
- **R2.5 `migrate:refresh`** — revierte todas las aplicadas y las vuelve a ejecutar.
- **R2.6 `migrate:reset`** — revierte todas las migraciones.
- **R2.7 `migrate:fresh`** — elimina todas las entidades de la base de datos y re-ejecuta todas las migraciones desde cero.

### R3 — Transacción por migración

- **R3.1** Si el adapter soporta transacciones y están habilitadas (`../transactions/`), cada `up`/`down` corre en una transacción: commit al success, rollback al fallo. Con transacciones deshabilitadas no hay rollback automático (cambios previos pueden persistir), y se advierte al iniciar la migración.
- **R3.2** En MongoDB, transacciones requieren replica set; sin él se aplica R3.1 en su modo degradado.

### R4 — Warning de pérdida de datos (agnóstico del adapter)

- **R4.1 — Detección.** Un cambio de esquema es **destructivo** cuando elimina una columna/colección o cambia el tipo de forma incompatible (incluida la conversión a/desde `localized`: `text` ↔ objeto por locale; caso nominal, no especial). La detección ocurre en dos puntos: al generar (`migrate:create`, diff config ↔ DB) y de nuevo **al aplicar** contra el estado real de la base de datos.
- **R4.2 — Reporte.** Para cada cambio destructivo con datos, se reporta tabla/colección, campo y número de filas/documentos afectados, con `DATA LOSS WARNING: Possible data loss detected`. Sin datos (0 filas) no hay prompt.
- **R4.3 — Confirmación.** Aplicar cambios destructivos requiere confirmación explícita: prompt interactivo `y/N` con TTY, o flag `--accept-data-loss` en ejecución no interactiva/CI. **Sin TTY y sin flag: abortar**, nunca aplicar en silencio.
- **R4.4 — Push mode.** El `push` de Postgres en dev aplica el mismo contrato: extrae el esquema actual, detecta cambios destructivos (p. ej. `You're about to delete title column in categories table with 3 items`) y pide `Accept warnings and push schema to database? (y/N)`; el modo no interactivo aborta sin flag.
- **R4.5 — Casos cubiertos por tests:** columna sin datos (sin prompt), columna con datos (prompt + conteo), conversión `localized` → simple y simple → `localized`, borrado de colección con documentos, y modo CI con/sin flag.

### R5 — Flujo push vs migraciones

- **R5.1** En Postgres, `push` (default en dev, `push: false` disponible) auto-sincroniza el esquema local: la DB de dev se trata como sandbox. Con `push: false`, sync solo por migraciones (errores frecuentes documentados, igual que Payload).
- **R5.2** Mezclar `push` y `migrate` sobre la misma DB de dev lanza un warning: los dos métodos no se usan de forma intercambiable.
- **R5.3** `migrate` en CI antes del build (`payload migrate && build` → `flexicms migrate && build`); si falla, el deploy se rechaza.
- **R5.4 `prodMigrations`** — opción del adapter que, **solo en producción**, ejecuta las migraciones pendientes al completar la inicialización de FlexiCMS. Pensada para servidores long-running; se documenta la penalización en cold starts serverless.

### R6 — Entornos y configuración específica

- **R6.1** La config con lógica por entorno puede generar migraciones divergentes; se documentan los mecanismos de mitigación de la doc (editar la migración generada, variables de entorno temporales al generar, ficheros por entorno).

## Definition of Done

- [x] Migraciones con `up`/`down` y `MigrateUpArgs`/`MigrateDownArgs` (`flexicms`, `req`, `db`/`session`); `migrationDir` cableado en ambos adapters con detección de ubicaciones comunes. — F1: `packages/db/src/migrate.ts` (`pnpm test:adapter-interface`, `packages/db/tests/migrations.test.ts`)
- [x] Comandos `migrate`, `migrate:create [nombre]` (`--skip-empty`, `--force-accept-warning`), `migrate:status`, `migrate:down`, `migrate:refresh`, `migrate:reset`, `migrate:fresh` operativos contra Postgres y MongoDB. — F2: `packages/cli` + `test/migrations/migrate-cli.int.spec.ts` (PostgreSQL live verde sobre base desechable; MongoDB condicional `MONGO_URI`, `skipIf` como el resto de suites live)
- [x] Una transacción por migración cuando el adapter las soporta (R3), con aviso en modo degradado. — F4: rollback físico verificado contra PostgreSQL live (`test/migrations/migrate-cli.int.spec.ts`); aviso del runner (`packages/db/src/migrate.ts` `warnRunMode`) testeado con/sin transacción en `packages/db/tests/migrations.test.ts` y `packages/cli/tests/cli.test.ts`.
- [x] Warning de data-loss en `migrate:create`, en la aplicación y en `push` (R4): detección de cambios destructivos, conteo de filas, prompt `y/N`, `--accept-data-loss` en CI, abort sin flag; conversión `localized` cubierta por tests. — aplicación (runner, re-verificación declarativa) y `push` (R4.4): F3 ✓; el diff completo de `migrate:create` con declaración `destructive` desde el diff y warning al generar: F4 ✓ (`packages/cli/src/generate.ts` + tests unit y live citados)
- [x] `prodMigrations` ejecutando solo en producción al inicializar. — F4: atributo `DatabaseAdapter.prodMigrations` + opción en ambas factorías; `createFlexicms.ensure` lo ejecuta tras `ensureSchema` con import perezoso; live en `test/migrations/migrate-cli.int.spec.ts`.
- [x] Warning anti-mix push/migraciones (R5.2). — F4: marker `_flexicms_meta` escrito por el push de dev con cambios; avisos en ambos sentidos (`packages/db/src/schema-diff.ts`, `packages/core/src/collections.ts`, `packages/db/src/migrate.ts`).
- [x] Suites en `packages/db/tests/` y `test/` (unit/int) cubriendo comandos, transaccionalidad y los casos de R4.5; `pnpm typecheck` en verde. — F5: `pnpm test:adapter-interface` (82), `pnpm test:cli` (26), `pnpm test:migrations` (PostgreSQL live), `test/core/unit/schema-push-warning.unit.spec.ts` (13); typecheck `@flexicms/db`/`core`/`cli`/`astro` en verde. Workflows por entorno: `workflows.md` (R6).
