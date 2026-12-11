# Tasks Jobs Queue — Schedules — FlexiCMS

- **Estado:** pendiente. Ninguna fase iniciada.
- **Evidencias previstas:** `test/jobs-queue/schedules.spec.ts`, `pnpm --filter @flexicms/cli test`, `pnpm --filter @flexicms/core typecheck`.

## Fase 1 — Contrato y parser

- [ ] `ScheduleConfig` (`cron`, `queue`, `hooks.beforeSchedule/afterSchedule`) aceptada en `jobs.tasks[].schedule` y `jobs.workflows[].schedule` (array, múltiple por queueable).
- [ ] `validateConfig`: cron parseable (5 y 6 campos), `queue` requerido, hooks tipados.
- [ ] Parser cron único compartido (dependencia elegida en D4) con "próxima ocurrencia" y evaluación de vencimiento.
- [ ] Test: cron inválido rechazado en `defineConfig`; 5 y 6 campos aceptados.

## Fase 2 — Stats y evaluación

- [ ] Global interno `flexicms_jobs_stats` (tabla fila-única en `ensureSchema`) con `lastScheduled` por queueable-key estable.
- [ ] Evaluación en `handleSchedules()`: schedules vencidos según `lastScheduled`; una ocurrencia por invocación aunque haya varias pendientes.
- [ ] `countRunnableOrActiveJobsForQueue({ queue, req, taskSlug?, workflowSlug?, onlyScheduled })` exportada desde `@flexicms/core`.
- [ ] `beforeSchedule` default: si existe job runnable/activo del mismo tipo → salta; custom devuelve `{ shouldSchedule, input }`.
- [ ] Encolado vía operación interna de `flexicms.jobs.queue` con `waitUntil` = próxima ocurrencia y `queue` del schedule.
- [ ] `afterSchedule` default actualiza stats; custom para logging/métricas.
- [ ] Tests: vencimiento encola; segunda invocación no duplica (idempotencia por ventana); `beforeSchedule` custom permite overlapping e input dinámico.

## Fase 3 — Disparadores

- [ ] Local API: `flexicms.jobs.handleSchedules({ queue?, req?, overrideAccess? })` montado en `createFlexicms`.
- [ ] Endpoint: `GET /api/flexicms-jobs/handle-schedules?queue=&allQueues=true` con `jobs.access.run` siempre evaluado (`packages/astro/src/injector/api.ts`).
- [ ] CLI: `flexicms jobs:handle-schedules --cron "* * * * *" [--queue <q> | --all-queues]` en `@flexicms/cli` con IO inyectable (`CLIIO`), loop por cron.
- [ ] `autoRun` llama `handleSchedules` de su cola por defecto; `disableScheduling: true` lo evita (contract completo en `../queues/`).
- [ ] Tests: endpoint con access ok/denied (patrón `createLocalReq`); CLI ejecuta y evalúa (unit con fake IO).

## Fase 4 — Verificación

- [ ] `test/jobs-queue/schedules.spec.ts` en verde: vencimiento, anti-duplicado, input dinámico, `allQueues`, `waitUntil` de próxima ocurrencia.
- [ ] Typecheck core/astro/cli en verde.
- [ ] Doc de FlexiCMS distingue `schedule` (recurrente) vs `waitUntil` (único) cuando exista la sección de user docs.
- [ ] Actualizar `specs/README.md` y este documento en el mismo commit al cerrar fases.
