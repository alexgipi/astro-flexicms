# Tasks Jobs Queue — Schedules — FlexiCMS

- **Estado:** completas Fases 1–4 (parser cron compartido `croner` + `ScheduleConfig` validada, global interno `flexicms_jobs_stats` con lifecycle R3 completo, disparadores Local API/endpoint/CLI y verificación memory), user docs publicadas en `docs-flexicms/jobs-queue/schedules.md` con la distinción `schedule` vs `waitUntil` y casos live PG/Mongo en verde 2026-12-11 (136 tests en `pnpm test:jobs`). El disparador `autoRun` (línea F3-4) quedó cerrado en `../queues/` F4 por contrato (ver `queues/tasks.md` F4). El nombre de suite responde al patrón Vitest (`*.int.spec.ts`), no al literal `schedules.spec.ts` del DoD original.
- **Evidencias:** `test/jobs-queue/schedules.int.spec.ts` (13 tests: lifecycle, idempotencia, anti-duplicado, hooks custom, allQueues, 6 campos, endpoint REST, access D6), `test/jobs-queue/config-validation.unit.spec.ts` (cron inválido 5/6 campos), `packages/cli/tests/jobs-cli.test.ts` (6 tests: flags, pasada única, `--all-queues`, loop `--cron` con sleep inyectable), `test/jobs-queue/rest.int.spec.ts` (doble propósito del endpoint `/run`), `pnpm --filter @flexicms/{core,astro,cli} typecheck` en verde.

## Fase 1 — Contrato y parser

- [x] `ScheduleConfig` (`cron`, `queue`, `hooks.beforeSchedule/afterSchedule`) aceptada en `jobs.tasks[].schedule` y `jobs.workflows[].schedule` (array, múltiple por queueable). El tipo ya vivía en `packages/core/src/flexi/types.ts` desde jobs-queue F1; el runtime llega con esta spec.
- [x] `validateConfig`: cron parseable (5 y 6 campos), `queue` requerido, hooks tipados. Evidencia: `isCronParseable` en `packages/core/src/jobs/cron.ts`, wired en `validateJobsConfig` (`packages/core/src/flexi/config-helpers.ts`); tests "rechaza cron no parseable..." y "acepta cron de 5 y de 6 campos" (`config-validation.unit.spec.ts`).
- [x] Parser cron único compartido (decisión D4: `croner`, dependencia única usada también por `autoRun` de `../queues/` y los flags `--cron` del CLI) con "próxima ocurrencia" (`nextCronOccurrence`) y evaluación de vencimiento (`isCronDue`). Evidencia: `packages/core/src/jobs/cron.ts`, export `@flexicms/core/jobs/cron`.
- [x] Test: cron inválido rechazado en `defineConfig`; 5 y 6 campos aceptados (ver Fase 1 evidencias).

## Fase 2 — Stats y evaluación

- [x] Global interno `flexicms_jobs_stats` (tabla fila-única en `ensureSchema`, decisión D5: invisible a REST/Admin) con `lastScheduled` por queueable-key estable `${task|workflow}:${slug}:${index}`. Evidencia: `ensureJobsStatsTable`/`readJobsStats`/`writeLastScheduled` (`packages/core/src/jobs/table.ts`), creado desde `ensureSchema` (`packages/core/src/collections.ts`); riesgo de la clave documentado en `plan.md`.
- [x] Evaluación en `handleSchedules()` (`packages/core/src/jobs/scheduler.ts`): schedules vencidos según `lastScheduled`; una ocurrencia por invocación aunque haya varias pendientes (salto del scheduler parado, riesgo documentado). Evidencia: tests "un schedule sin lastScheduled está vencido...", "idempotencia por ventana...".
- [x] `countRunnableOrActiveJobsForQueue({ queue, req, taskSlug?, workflowSlug?, onlyScheduled })` exportada desde `@flexicms/core` (`jobs/scheduler.ts`). Cuenta pending (incluye programados con `waitUntil` futuro) o processing, no finalizados; `onlyScheduled` filtra por la marca de log `state: 'scheduled'` que pone el propio scheduler al encolar.
- [x] `beforeSchedule` default: si existe job runnable/activo del mismo tipo encolado por el scheduler → salta (uso canónico de la doc de Payload, `onlyScheduled: true`); custom devuelve `{ shouldSchedule, input }` (overlapping e input dinámico permitidos). Evidencia: tests "anti-duplicado default...", "un job encolado manualmente no bloquea...", "beforeSchedule custom permite overlapping...".
- [x] Encolado vía operación interna de `flexicms.jobs.queue` con `waitUntil` = próxima ocurrencia y `queue` del schedule (nunca la vencida histórica). Evidencia: `handleSchedulesOperation` (`scheduler.ts`); test "encola con waitUntil de próxima ocurrencia".
- [x] `afterSchedule` default actualiza stats (siempre, también con hook custom); custom para logging/métricas. Evidencia: test "afterSchedule custom corre tras el encolado".
- [x] Tests: vencimiento encola; segunda invocación no duplica (idempotencia por ventana); `beforeSchedule` custom permite overlapping e input dinámico.

## Fase 3 — Disparadores

- [x] Local API: `flexicms.jobs.handleSchedules({ queue?, allQueues?, req?, overrideAccess? })` montado en `createFlexicms` (`packages/core/src/local-api/instance.ts`), tipo en `FlexiCmsJobs`. Con `overrideAccess: false` evalúa `jobs.access.run` (decisión D6).
- [x] Endpoint: `GET /api/flexicms-jobs/handle-schedules?queue=&allQueues=true` (`packages/astro/src/pages/api/flexicms-jobs/handle-schedules.ts`, registrado en `injector/api.ts`) con `jobs.access.run` **siempre** evaluado (patrón CRON_SECRET testeable vía `buildJobsAccessRequest`). Evidencia: tests "200 con user autenticado...", "anónimo deniega con 403...". Además, el endpoint `/api/flexicms-jobs/run` de `../queues/` F3 ahora cumple su doble propósito: sin `disableScheduling` también dispara `handleSchedules` antes de ejecutar (test "doble propósito..." en `rest.int.spec.ts`).
- [x] CLI: `flexicms jobs:handle-schedules --cron "* * * * *" [--queue <q> | --all-queues]` en `@flexicms/cli` con IO inyectable (`CLIIO`) y loop por cron con sleep inyectable (`packages/cli/src/index.ts`, dispatcher compartido con `MIGRATE_COMMANDS`). Sin `--cron` corre una vez. Evidencia: `packages/cli/tests/jobs-cli.test.ts`.
- [x] `autoRun` llama `handleSchedules` de su cola por defecto; `disableScheduling: true` lo evita — cerrado en `../queues/` F4. Evidencia: `runAutoRunTick` (`packages/core/src/jobs/auto-run.ts`) y `test/jobs-queue/auto-run.int.spec.ts` ("tick por defecto encola los schedules...", "disableScheduling salta handleSchedules").
- [x] Tests: endpoint con access ok/denied; CLI ejecuta y evalúa (unit con fake IO).

## Fase 4 — Verificación

- [x] `test/jobs-queue/schedules.int.spec.ts` en verde: vencimiento, anti-duplicado, input dinámico, `allQueues`, `waitUntil` de próxima ocurrencia, workflows scheduled, cron de 6 campos y `countRunnableOrActiveJobsForQueue`. Suite completa en su momento: 104 tests con `auto-run.int.spec.ts` de `../queues/` F4; hoy `pnpm test:jobs` son 136 tras el override puntual `processingOrder` de `../queues/` F1 y la verificación live PG/Mongo (`live-adapters.int.spec.ts`, que cubre `handleSchedules` end-to-end sobre ambos motores con idempotencia por ventana).
- [x] Typecheck core/astro/cli en verde.
- [x] Doc de FlexiCMS distingue `schedule` (recurrente) vs `waitUntil` (único): publicada en `docs-flexicms/jobs-queue/schedules.md` (§ When to use Schedules, tabla de comparación + `jobs.md` § `waitUntil`), con el `schedulePublish` de `versions/` como ejemplo canónico de job único futuro.
- [x] Actualizar `specs/README.md` y este documento en el mismo commit al cerrar fases. Evidencia: este commit (F1–F4).
