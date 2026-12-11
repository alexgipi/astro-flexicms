# Tasks Jobs Queue — Queues — FlexiCMS

- **Estado:** pendiente. Ninguna fase iniciada.
- **Evidencias previstas:** `test/jobs-queue/queues.spec.ts`, `test/jobs-queue/runner.spec.ts`, `test/jobs-queue/rest.spec.ts`, `pnpm --filter @flexicms/cli test`, `pnpm --filter @flexicms/astro typecheck`.

## Fase 1 — Runner core

- [ ] `flexicms.jobs.run({ queue?, limit?, allQueues?, where? })`: query de recogida (`processing: false`, `waitUntil` nulo o pasado, FIFO default, `limit` default 10) sobre `flexicms_jobs`.
- [ ] `flexicms.jobs.runByID({ id })`.
- [ ] Por job: marcar `processing: true` → ejecutar task/workflow → éxito (`completedAt`, `deleteJobOnComplete`) / fallo (reintentos del motor, `totalTried`, `hasError` agotados).
- [ ] Cancelación comprobada entre tasks; `processingOrder` (string global, por-cola `{ default, queues }` y función `({ queue })`), sintaxis sort de `flexicms.find`.
- [ ] Exclusión por `concurrencyKey` en la recogida con `enableConcurrencyControl` (keys en curso excluyen pending; en lote, primero gana y el resto vuelve a `processing: false`).
- [ ] Tests: FIFO/LIFO; `waitUntil` futuro no se recoge; reintento reencola; `runByID` independiente de cola; exclusión por key.

## Fase 2 — CLI `jobs:run`

- [ ] Comando `jobs:run` en `@flexicms/cli` (mismo dispatcher que `migrate:*`, IO inyectable `CLIIO`).
- [ ] Flags: `--queue`, `--limit`, `--cron` (loop con el parser compartido), `--all-queues`, `--handle-schedules` (también ejecuta `handleSchedules` de la cola).
- [ ] Carga de `flexicms.config.ts` igual que `migrate` (`CONFIG_FILES`) y `getFlexicms()` sin evaluar `jobs.access` (D3).
- [ ] Tests unit con fake IO: flags parseados, dispatch correcto, loop cron con timer inyectable.

## Fase 3 — Endpoint REST

- [ ] `GET /api/flexicms-jobs/run` en `packages/astro/src/injector/api.ts`: `limit` (default 10), `queue` (default `'default'`), `allQueues`, `disableScheduling` (default false → también maneja schedules).
- [ ] `jobs.access.run` **siempre** evaluado; respuesta JSON con jobs ejecutados/fallidos.
- [ ] Patrón `CRON_SECRET` documentado y testeable: `jobs.access.run` custom leyendo `Authorization: Bearer <secret>` del `req`.
- [ ] Test HTTP: 200 con user autenticado; 401/403 anónimo; `allQueues` y `limit` respetados.

## Fase 4 — `autoRun`

- [ ] `jobs.autoRun` (array o función `(flexicms) => array`) y `jobs.shouldAutoRun` (default true, evaluado por tick) en `JobsConfig`.
- [ ] Arranque desde la integración de Astro en modo servidor persistente (dev/standalone/Node adapter); sin arranque en build estático/serverless (D1) con warning si `autoRun` está configurado en un entorno serverless detectable.
- [ ] Cada tick: `shouldAutoRun` → `handleSchedules` de la cola (salvo `disableScheduling: true`) → `run` de la cola con `limit`.
- [ ] Teardown del timer en el ciclo de vida de la integración (HMR-safe).
- [ ] Tests: tick ejecuta run + handleSchedules; `disableScheduling` solo runea; `shouldAutoRun: false` salta.

## Fase 5 — Verificación y cierre

- [ ] Suites `test/jobs-queue/{queues,runner,rest}.spec.ts` en verde (adapter memory; live PG/Mongo siguiendo el patrón de otras suites si aplica).
- [ ] Typecheck core/astro/cli y build del template en verde.
- [ ] Documentar troubleshooting canónico (mismatch de cola, `waitUntil` futuro, serverless sin `autoRun`, worker crasheado con `processing: true`, single-runner por cola).
- [ ] Desbloquear `schedulePublish` en `specs/versions/` (V4.11) — cross-check con su tasks.md.
- [ ] Actualizar `specs/README.md` y este documento en el mismo commit al cerrar fases.
