# Plan Jobs Queue — Queues — FlexiCMS

- **Última actualización:** 2026-12-11 (F1 + F2 + F3 + F4 + F5 completa: endurecimiento del worker, override puntual `processingOrder` en `run`, user docs y verificación live PG/Mongo)
- **Estado:** Fases 1–5 completas (runner core, CLI `jobs:run`, endpoint REST con doble propósito, `autoRun`/`shouldAutoRun`; Fase 5 con sus dos ítems de endurecimiento, el override puntual `processingOrder` resuelto como opción de `flexicms.jobs.run` —parity `RunJobsArgs` de Payload; la opción muerta de `queue` se retiró con desviación documentada—, el troubleshooting canónico publicado en `docs-flexicms/jobs-queue/queues.md` y **verificación live PG/Mongo en verde 2026-12-11** vía `test/jobs-queue/live-adapters.int.spec.ts` (12 tests condicionales: end-to-end, LIFO puntual, `waitUntil`, reintentos, cancelación y `handleSchedules`); la corrida detectó y cerró un bug del adapter PG —`equals: null` generaba `column = NULL` en vez de `IS NULL`—, con caso permanente en `@flexicms/db/conformance` y paridad del fake memory). `schedulePublish` de `versions/` cableado al worker. Cuatro disparadores del sistema de jobs cerrados (CLI, `autoRun`, endpoint, Local API).
- **Referencia:** `../../../docs/jobs-queue/queues.mdx`
- **Depende de:** `../jobs/spec.md` (colección/access), `../schedules/spec.md` (cron/handleSchedules)

## Estado actual

- F1 cerrada: `runJobsOperation`/`runJobsByIDOperation` (`packages/core/src/jobs/runner.ts`) montadas como `flexicms.jobs.run`/`runByID` (`instance.ts`): recogida con `processing: false` + `hasError`/`completedAt`/`cancelledAt` excluidos + `waitUntil` nulo o pasado (`or`), FIFO default con `resolveProcessingOrder` (string / `{ default, queues }` / función), `limit` default 10, `where` del caller fusionado con `and`, `allQueues` sin filtro de cola. Ejecución: marca `processing: true` → handler (task directo o invoker runtime de workflows) → éxito (`completedAt`, `taskStatus`, `onSuccess`, `deleteJobOnComplete`) / fallo (`onFail`, reintento con `totalTried` o `hasError` agotados) / cancelación (`JobCancelledError` → `cancelledAt`; señal interna entre tasks). Exclusión por `concurrencyKey` (keys en curso + primero-gana en lote). Evidencia: `test/jobs-queue/runner.int.spec.ts` (24 tests, incl. el override puntual `processingOrder` de F1) + `workflows.int.spec.ts` (invokers/reanudación).
- F3 cerrada: endpoint `GET /api/flexicms-jobs/run` (`packages/astro/src/pages/api/flexicms-jobs/run.ts`, registrado en `injector/api.ts`): `limit`/`queue`/`allQueues`/`disableScheduling` y `jobs.access.run` **siempre** evaluado; `buildJobsAccessRequest` propaga `headers` para el patrón `CRON_SECRET` (`Authorization: Bearer <secret>`). Export `./pages/*` añadido a `@flexicms/astro` para consumo de tests. Evidencia: `test/jobs-queue/rest.int.spec.ts` (4 tests, handler invocado con `APIContext` sintético como `test/astro/integration/auth-hooks.int.spec.ts`).
- CLI con dispatcher literal y `CLIIO` inyectable (`packages/cli/src/index.ts`): `jobs:run` y `jobs:handle-schedules` comparten dispatcher, `CONFIG_FILES`, loop cron (`runJobsCLIWithCron`) y `getFlexicms()` sin access (D3).
- F5 (endurecimiento del worker): `runJobsCLIWithCron` atrapa errores transitorios del tick, los reporta por `io.error` y reprograma la siguiente ocurrencia en vez de salir con código 1 (test con `processingOrder` que lanza una vez y sleep inyectable de dos ticks). `validateAutoRunEntry` (`packages/core/src/flexi/config-helpers.ts`) es el validador único de `cron`/`queue`/`limit`/`disableScheduling`, usado por `validateConfig` (forma array) y por `resolveAutoRunEntries` (forma función). Evidencia: `pnpm test:jobs` 136/136, CLI 41/41.
- La integración de Astro (`packages/astro/src/index.ts`) arranca middleware, monta rutas y ahora gestiona los timers de `autoRun` en dev (`astro:server:setup`/`astro:server:done`), reiniciándolos al recargar la config (HMR). Para servidores compilados, `startAutoRun()` se exporta desde `@flexicms/astro` y lo invoca el entrypoint.
- `specs/versions/spec.md` V4.11 exige un worker **durable independiente del ciclo HTTP** para `schedulePublish`: el CLI + `autoRun` en proceso persistente lo satisfacen; un timer ligado a un request NO. Ya cableado: `flexicms.jobs.schedulePublish()` encola con `waitUntil` el task interno resuelto por `jobs/registry.ts`.
- La suite de conformance de adapters (`@flexicms/db/conformance`) es el lugar natural si algún día se exige claiming atómico (R6).

## Enfoque

1. Runner core (`flexicms.jobs.run/runByID`): query de recogida por cola (`processing: false`, `waitUntil` elegible, `processingOrder`, `limit`), marca/ejecución/resultado con reintentos del motor de `../tasks/`.
2. Exclusión por `concurrencyKey` integrada en la query de recogida (keys en curso excluyen pending).
3. CLI `jobs:run` con loop cron opcional y `--handle-schedules`; reutiliza el parser de `../schedules/`.
4. `autoRun` en la integración de Astro: iniciar/parar timers con el ciclo de vida del servidor, respetando `shouldAutoRun` y `disableScheduling`.
5. Endpoint `/api/flexicms-jobs/run` en el injector, con `jobs.access.run` y query params de Payload.

## Decisiones

- **D1 — `autoRun` vive en la integración de Astro, no en el core:** el core solo expone el tick puro (`@flexicms/core/jobs/auto-run`); la integración arranca timers en dev y `startAutoRun()` (exportado por `@flexicms/astro`) los arranca en el entrypoint de un servidor Node standalone, porque los hooks de integración no cubren el servidor compilado. En build estático/serverless no se arranca: se avisa (`isServerlessEnvironment`) y se devuelve un controller inerte (misma advertencia que Payload para Vercel).
- **D2 — Single-runner por cola en V1** (spec R6): el claiming atómico exige capacidades del adapter que hoy no existen; abrirlo como decisión de `adapter-interface` con su conformance cuando haya demanda. Documentar claramente para que nadie despliegue 2 runners por cola.
- **D3 — CLI no evalúa `jobs.access`:** corre con acceso directo al server/db, como los bin scripts de Payload. El endpoint siempre evalúa; Local API con `overrideAccess: false`.
- **D4 — Parser cron único** compartido con `../schedules/` (D4 de su plan): flags `--cron` de CLI y `autoRun.cron` usan la misma librería.
- **D5 — `run` endpoint maneja schedules por defecto** (`disableScheduling=false`), parity con Payload: un solo endpoint cron externo basta en serverless.

## Riesgos

- **El runner es donde todo converge** (reintentos, cancelación, concurrency, deleteJobOnComplete, waitUntil): implementarlo antes de cerrar `../tasks/` F4 y `../workflows/` F2 produce rework — respetar el orden.
- Timers de `autoRun` en dev con HMR de Astro pueden duplicarse/pararse: escuchar el ciclo de vida de la integración y limpiar en teardown; documentar el restart como hace Payload con HMR de Next.
- `processing: true` huérfano por crash: sin claiming atómico no hay recuperación automática en V1 — documentar la recuperación manual (reset confirmado) en troubleshooting.
- El `where` de `flexicms.jobs.run` usa la misma sintaxis que `find`: reutilizar el builder de where existente, no reimplementar.

## Orden sugerido

1. `../tasks/` + `../workflows/` + `../jobs/` (motor y persistencia) ✔ necesario
2. `../schedules/` (parser cron + handleSchedules) ✔ necesario para `--handle-schedules` y `autoRun`
3. Esta spec completa (runner core → CLI → endpoint → autoRun)
4. ✅ Cierre transversal: `schedulePublish` de `specs/versions/` desbloqueado y cableado (V4.11)
