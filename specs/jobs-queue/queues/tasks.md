# Tasks Jobs Queue — Queues — FlexiCMS

- **Estado:** Fases 1–4 completas (runner core, CLI `jobs:run`, endpoint REST con doble propósito y `autoRun`/`shouldAutoRun`); Fase 5 con sus dos ítems de endurecimiento cerrados (loop `--cron` tolerante a errores transitorios y revalidación de `queue`/`limit` en la forma función de `autoRun`) y `schedulePublish` de `versions/` cableado al worker; pendiente aún de verificación live y troubleshooting/user docs. Cuatro disparadores del sistema de jobs cerrados (CLI, `autoRun`, endpoint, Local API).
- **Evidencias:** `test/jobs-queue/runner.int.spec.ts` (F1, 23 tests), `workflows.int.spec.ts` (8), `rest.int.spec.ts` (F3 + endpoint `schedule-publish`, 6), `auto-run.int.spec.ts` (F4, 8), `config-validation.unit.spec.ts` (F5 revalidación), `packages/cli/tests/jobs-cli.test.ts` (F2 + schedules F3 + F5 loop, 41); `pnpm test:jobs` 107/107, CLI 41/41, typecheck core/astro/cli y build del template en verde. El sufijo `*.int.spec.ts` responde al patrón de los proyectos Vitest de la suite (`test/vitest.config.ts`), no al nombre literal `queues.spec.ts` del DoD original.

## Fase 1 — Runner core

- [x] `flexicms.jobs.run({ queue?, limit?, allQueues?, where? })`: query de recogida (`processing: false`, `hasError`/`completedAt`/`cancelledAt` excluidos, `waitUntil` nulo o pasado, FIFO default, `limit` default 10) sobre `flexicms_jobs`. Evidencia: `runJobsOperation` (`packages/core/src/jobs/runner.ts`); tests "ejecuta un task job", "orden default FIFO por createdAt", "waitUntil futuro no se recoge", "limit recorta el lote".
- [x] `flexicms.jobs.runByID({ id })`. Evidencia: `runJobsByIDOperation`; tests "runByID ejecuta un job concreto...", "runByID de un ID inexistente lanza 404".
- [x] Por job: marcar `processing: true` → ejecutar task/workflow → éxito (`completedAt`, `deleteJobOnComplete`) / fallo (reintentos del motor, `totalTried`, `hasError` agotados). Evidencia: `runMarkedJob` (`runner.ts`); tests "quedan reintentos: vuelve a la cola...", "sin retries declarados no reintenta", "deleteJobOnComplete true elimina el job al completar" (booleano y función).
- [x] Cancelación comprobada entre tasks; `processingOrder` (string global, por-cola `{ default, queues }` y función `({ queue })`), sintaxis sort de `flexicms.find` (parser `'-field'` → `SortKey`). Evidencia: `JobCancelledSignal` + `getFresh` entre invokers; tests "processingOrder string '-createdAt' invierte a LIFO", "processingOrder por cola...", "cancelar un job running: el task actual termina, los posteriores no corren".
- [x] Exclusión por `concurrencyKey` en la recogida con `enableConcurrencyControl` (keys en curso excluyen pending; en lote, primero gana y el resto vuelve a `processing: false`). Evidencia: bloque de `runJobsOperation`; tests "en un lote solo corre el primero por key", "una key en curso excluye los pending", "sin enableConcurrencyControl no hay exclusión".
- [x] Access: `jobs.access.run` solo con `overrideAccess: false` en Local API (default autenticado). Evidencia: `evaluateJobsAccess` en `runJobsOperation`/`runJobsByIDOperation`; tests "overrideAccess: false anónimo deniega con 403", "jobs.access.run custom".
- [ ] Override puntual `processingOrder` al encolar (opción ya aceptada en `QueueJobOptions`; no se persiste por job ni se aplica por lote) — pendiente de decisión de persistencia.

## Fase 2 — CLI `jobs:run`

- [x] Comando `jobs:run` en `@flexicms/cli` (mismo dispatcher que `migrate:*`, IO inyectable `CLIIO` — compartido con `jobs:handle-schedules` de `../schedules/`). Evidencia: `JOBS_COMMANDS`/`jobsRunCommand` en `packages/cli/src/index.ts`.
- [x] Flags: `--queue`, `--limit`, `--cron` (loop con el parser compartido y sleep inyectable), `--all-queues`, `--handle-schedules` (también ejecuta `handleSchedules` de la cola). Evidencia: `parseCLIArgs`/`runJobsCLIWithCron` y tests "parsea --limit...", "--cron entra en loop...", "--handle-schedules encola...".
- [x] Carga de `flexicms.config.ts` igual que `migrate` (`CONFIG_FILES`) y `getFlexicms()` sin evaluar `jobs.access` (D3, `overrideAccess: true`).
- [x] Tests unit con fake IO: flags parseados, dispatch correcto, loop cron con timer inyectable. Evidencia: `packages/cli/tests/jobs-cli.test.ts` (40 tests totales).

## Fase 3 — Endpoint REST

- [x] `GET /api/flexicms-jobs/run` en `packages/astro/src/injector/api.ts` → `packages/astro/src/pages/api/flexicms-jobs/run.ts`: `limit` (default 10), `queue` (default `'default'`), `allQueues`, `disableScheduling` — desde `../schedules/` F3 el default (`false`) también dispara `handleSchedules` de la cola antes de ejecutar (doble propósito parity Payload; test "doble propósito..." en `rest.int.spec.ts`).
- [x] `jobs.access.run` **siempre** evaluado; respuesta JSON con jobs ejecutados/fallidos (`{ executed, failed, results }`). Evidencia: tests "200 con user autenticado", "anónimo deniega con 403".
- [x] Patrón `CRON_SECRET` documentado y testeable: `jobs.access.run` custom leyendo `Authorization: Bearer <secret>` del `req` (`buildJobsAccessRequest` propaga `headers`). Evidencia: test "patrón CRON_SECRET: access.run custom inspecciona Authorization desde req.headers".
- [x] Test HTTP: 200 con user autenticado; 403 anónimo; `allQueues` y `limit` respetados. Evidencia: `test/jobs-queue/rest.int.spec.ts` (handler exportado con `APIContext` sintético; export `./pages/*` de `@flexicms/astro`).

## Fase 4 — `autoRun`

- [x] `jobs.autoRun` (array o función `(flexicms) => array`) y `jobs.shouldAutoRun` (default true, evaluado por tick) en `JobsConfig` — tipos reales `AutoRunConfig` en `packages/core/src/jobs/types.ts`, validación en `config-helpers.ts`; tests en `config-validation.unit.spec.ts`.
- [x] Arranque desde la integración de Astro en modo servidor persistente (dev vía `astro:server:setup`; Node standalone vía `startAutoRun()` exportado por `@flexicms/astro` para el entrypoint); sin arranque en build estático/serverless (D1) con warning detectable (`isServerlessEnvironment`). Evidencia: `packages/astro/src/index.ts`, `packages/astro/src/jobs/auto-run.ts`.
- [x] Cada tick: `shouldAutoRun` → `handleSchedules` de la cola (salvo `disableScheduling: true`) → `run` de la cola con `limit`. Evidencia: `runAutoRunTick` (`packages/core/src/jobs/auto-run.ts`).
- [x] Teardown del timer en el ciclo de vida de la integración (HMR-safe): `astro:server:done` para el controller, reinicio al recargar la config en el watcher; `AutoRunController.stop()` cancela timers y evita reprogramar.
- [x] Tests: tick ejecuta run + handleSchedules; `disableScheduling` solo runea; `shouldAutoRun: false` salta; `limit`, resolución de entradas, detección serverless y timers reprogramables. Evidencia: `test/jobs-queue/auto-run.int.spec.ts` (8 tests).

## Fase 5 — Verificación y cierre

- [ ] Suites `test/jobs-queue/{runner,rest,auto-run}.int.spec.ts`, `config-validation.unit.spec.ts` + `packages/cli/tests/jobs-cli.test.ts` en verde (hecho: `pnpm test:jobs` 107/107, CLI 41/41); casos live PG/Mongo siguiendo el patrón de otras suites si aplica.
- [x] Endurecer el loop `--cron` del CLI: un error transitorio del tick (p. ej. DB caída momentáneamente) se reporta por `io.error` y el worker continúa con el siguiente tick en lugar de salir con código 1. Evidencia: try/catch en `runJobsCLIWithCron` (`packages/cli/src/index.ts`) + test "--cron sobrevive a un error transitorio del tick y continúa con el siguiente" en `packages/cli/tests/jobs-cli.test.ts` (cli 41/41).
- [x] Revalidar `queue` y `limit` en las entradas devueltas por la forma función de `jobs.autoRun`: validador compartido `validateAutoRunEntry` en `packages/core/src/flexi/config-helpers.ts`, usado tanto por `validateConfig` (array) como por `resolveAutoRunEntries` (`packages/core/src/jobs/auto-run.ts`). Evidencia: test "revalida queue y limit de las entradas devueltas por la forma función de autoRun" en `test/jobs-queue/config-validation.unit.spec.ts` (`pnpm test:jobs` 107/107).
- [x] Typecheck core/astro/cli y build del template en verde. Evidencia: `pnpm --filter @flexicms/{core,astro,cli} typecheck`, `pnpm --dir templates/basic typecheck`, `pnpm --dir templates/basic build`.
- [ ] Documentar troubleshooting canónico (mismatch de cola, `waitUntil` futuro, serverless sin `autoRun`, worker crasheado con `processing: true`, single-runner por cola). Parcial: R6 del spec lo recoge; la doc de usuario de FlexiCMS no existe todavía.
- [x] Desbloquear `schedulePublish` en `specs/versions/` (V4.11): los disparadores disponibles (`handleSchedules` + parser cron + `autoRun` + CLI `jobs:run`) se usan ahora desde versions vía `flexicms.jobs.schedulePublish()` (job con `waitUntil` y task interno resuelto por `jobs/registry.ts`). Evidencia: `test/versions/schedule-publish.int.spec.ts`, `test/astro/ssr/schedule-publish-admin.spec.ts` y `test/jobs-queue/rest.int.spec.ts`; `pnpm test:jobs` 107/107.
- [x] Actualizar `specs/README.md` y este documento en el mismo commit al cerrar fases. Evidencia: commit F1+F3, commit `ce0eeed` (`../schedules/` F1–F4) y este commit (F2 CLI + F4 `autoRun`).
