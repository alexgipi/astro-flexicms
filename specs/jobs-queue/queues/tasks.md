# Tasks Jobs Queue — Queues — FlexiCMS

- **Estado:** en curso. Fase 1 completa (runner core `flexicms.jobs.run`/`runByID` en `packages/core/src/jobs/runner.ts`, tests en `test/jobs-queue/runner.int.spec.ts` + `workflows.int.spec.ts`); Fase 3 completa (endpoint `/api/flexicms-jobs/run` con `jobs.access.run` siempre evaluado y, desde `../schedules/` F3, doble propósito completo: sin `disableScheduling` también dispara `handleSchedules`); Fases 2 (CLI `jobs:run`) y 4 (`autoRun`) pendientes. El flag `--handle-schedules` de F2 ya tiene su runtime disponible (`flexicms jobs:handle-schedules`, spec `../schedules/`).
- **Evidencias:** `test/jobs-queue/runner.int.spec.ts` (F1, 23 tests), `test/jobs-queue/workflows.int.spec.ts` (invokers/reanudación, 8 tests), `test/jobs-queue/rest.int.spec.ts` (F3, 4 tests), `pnpm --filter @flexicms/core typecheck` + `pnpm --filter @flexicms/astro typecheck` en verde. El sufijo `*.int.spec.ts` responde al patrón de los proyectos Vitest de la suite (`test/vitest.config.ts`), no al nombre literal `queues.spec.ts` del DoD original.

## Fase 1 — Runner core

- [x] `flexicms.jobs.run({ queue?, limit?, allQueues?, where? })`: query de recogida (`processing: false`, `hasError`/`completedAt`/`cancelledAt` excluidos, `waitUntil` nulo o pasado, FIFO default, `limit` default 10) sobre `flexicms_jobs`. Evidencia: `runJobsOperation` (`packages/core/src/jobs/runner.ts`); tests "ejecuta un task job", "orden default FIFO por createdAt", "waitUntil futuro no se recoge", "limit recorta el lote".
- [x] `flexicms.jobs.runByID({ id })`. Evidencia: `runJobsByIDOperation`; tests "runByID ejecuta un job concreto...", "runByID de un ID inexistente lanza 404".
- [x] Por job: marcar `processing: true` → ejecutar task/workflow → éxito (`completedAt`, `deleteJobOnComplete`) / fallo (reintentos del motor, `totalTried`, `hasError` agotados). Evidencia: `runMarkedJob` (`runner.ts`); tests "quedan reintentos: vuelve a la cola...", "sin retries declarados no reintenta", "deleteJobOnComplete true elimina el job al completar" (booleano y función).
- [x] Cancelación comprobada entre tasks; `processingOrder` (string global, por-cola `{ default, queues }` y función `({ queue })`), sintaxis sort de `flexicms.find` (parser `'-field'` → `SortKey`). Evidencia: `JobCancelledSignal` + `getFresh` entre invokers; tests "processingOrder string '-createdAt' invierte a LIFO", "processingOrder por cola...", "cancelar un job running: el task actual termina, los posteriores no corren".
- [x] Exclusión por `concurrencyKey` en la recogida con `enableConcurrencyControl` (keys en curso excluyen pending; en lote, primero gana y el resto vuelve a `processing: false`). Evidencia: bloque de `runJobsOperation`; tests "en un lote solo corre el primero por key", "una key en curso excluye los pending", "sin enableConcurrencyControl no hay exclusión".
- [x] Access: `jobs.access.run` solo con `overrideAccess: false` en Local API (default autenticado). Evidencia: `evaluateJobsAccess` en `runJobsOperation`/`runJobsByIDOperation`; tests "overrideAccess: false anónimo deniega con 403", "jobs.access.run custom".
- [ ] Override puntual `processingOrder` al encolar (opción ya aceptada en `QueueJobOptions`; no se persiste por job ni se aplica por lote) — pendiente de decisión de persistencia.

## Fase 2 — CLI `jobs:run`

- [ ] Comando `jobs:run` en `@flexicms/cli` (mismo dispatcher que `migrate:*`, IO inyectable `CLIIO` — ya usado por `jobs:handle-schedules` de `../schedules/`).
- [ ] Flags: `--queue`, `--limit`, `--cron` (loop con el parser compartido), `--all-queues`, `--handle-schedules` (también ejecuta `handleSchedules` de la cola — requiere `../schedules/`).
- [ ] Carga de `flexicms.config.ts` igual que `migrate` (`CONFIG_FILES`) y `getFlexicms()` sin evaluar `jobs.access` (D3).
- [ ] Tests unit con fake IO: flags parseados, dispatch correcto, loop cron con timer inyectable.

## Fase 3 — Endpoint REST

- [x] `GET /api/flexicms-jobs/run` en `packages/astro/src/injector/api.ts` → `packages/astro/src/pages/api/flexicms-jobs/run.ts`: `limit` (default 10), `queue` (default `'default'`), `allQueues`, `disableScheduling` — desde `../schedules/` F3 el default (`false`) también dispara `handleSchedules` de la cola antes de ejecutar (doble propósito parity Payload; test "doble propósito..." en `rest.int.spec.ts`).
- [x] `jobs.access.run` **siempre** evaluado; respuesta JSON con jobs ejecutados/fallidos (`{ executed, failed, results }`). Evidencia: tests "200 con user autenticado", "anónimo deniega con 403".
- [x] Patrón `CRON_SECRET` documentado y testeable: `jobs.access.run` custom leyendo `Authorization: Bearer <secret>` del `req` (`buildJobsAccessRequest` propaga `headers`). Evidencia: test "patrón CRON_SECRET: access.run custom inspecciona Authorization desde req.headers".
- [x] Test HTTP: 200 con user autenticado; 403 anónimo; `allQueues` y `limit` respetados. Evidencia: `test/jobs-queue/rest.int.spec.ts` (handler exportado con `APIContext` sintético; export `./pages/*` de `@flexicms/astro`).

## Fase 4 — `autoRun`

- [ ] `jobs.autoRun` (array o función `(flexicms) => array`) y `jobs.shouldAutoRun` (default true, evaluado por tick) en `JobsConfig`.
- [ ] Arranque desde la integración de Astro en modo servidor persistente (dev/standalone/Node adapter); sin arranque en build estático/serverless (D1) con warning si `autoRun` está configurado en un entorno serverless detectable.
- [ ] Cada tick: `shouldAutoRun` → `handleSchedules` de la cola (salvo `disableScheduling: true`) → `run` de la cola con `limit`.
- [ ] Teardown del timer en el ciclo de vida de la integración (HMR-safe).
- [ ] Tests: tick ejecuta run + handleSchedules; `disableScheduling` solo runea; `shouldAutoRun: false` salta.

## Fase 5 — Verificación y cierre

- [ ] Suites `test/jobs-queue/{runner,rest}.int.spec.ts` en verde (hecho hasta F3: 94 tests en `pnpm test:jobs`, incluyendo `schedules.int.spec.ts`); CLI/autoRun añadirán las suyas; casos live PG/Mongo siguiendo el patrón de otras suites si aplica.
- [ ] Typecheck core/astro/cli y build del template en verde. Parcial: core + astro + cli en verde tras `../schedules/` F1–F4 (cli typecheck ya existe); falta el build del template al cerrar F2/F4.
- [ ] Documentar troubleshooting canónico (mismatch de cola, `waitUntil` futuro, serverless sin `autoRun`, worker crasheado con `processing: true`, single-runner por cola). Parcial: R6 del spec lo recoge; la doc de usuario de FlexiCMS no existe todavía.
- [ ] Desbloquear `schedulePublish` en `specs/versions/` (V4.11) — cross-check con su tasks.md: el runtime de schedules ya existe (`handleSchedules` + parser cron); falta el disparador desde versions (job `waitUntil`) y `autoRun`.
- [x] Actualizar `specs/README.md` y este documento en el mismo commit al cerrar fases. Evidencia: commit F1+F3 y este commit (doble propósito del endpoint vía `../schedules/`).
