# Plan Jobs Queue — Queues — FlexiCMS

- **Última actualización:** 2026-12-11
- **Estado:** propuesta, sin implementar. Fases 1–5 de `tasks.md` sin empezar.
- **Referencia:** `../../../docs/jobs-queue/queues.mdx`
- **Depende de:** `../jobs/spec.md` (colección/access), `../schedules/spec.md` (cron/handleSchedules)

## Estado actual

- No hay runner de jobs ni `autoRun`. La integración de Astro (`packages/astro/src/index.ts`) ya arranca middleware y monta rutas (`packages/astro/src/injector/api.ts`) — punto de arranque de `autoRun`.
- CLI con dispatcher literal y IO inyectable (`packages/cli/src/index.ts`, patrón `MIGRATE_COMMANDS`/`CLIIO`): molde directo para `jobs:run`/`jobs:handle-schedules`.
- `specs/versions/spec.md` V4.11 exige un worker **durable independiente del ciclo HTTP** para `schedulePublish`: el CLI + `autoRun` en proceso persistente lo satisfacen; un timer ligado a un request NO.
- La suite de conformance de adapters (`@flexicms/db/conformance`) es el lugar natural si algún día se exige claiming atómico (R6).

## Enfoque

1. Runner core (`flexicms.jobs.run/runByID`): query de recogida por cola (`processing: false`, `waitUntil` elegible, `processingOrder`, `limit`), marca/ejecución/resultado con reintentos del motor de `../tasks/`.
2. Exclusión por `concurrencyKey` integrada en la query de recogida (keys en curso excluyen pending).
3. CLI `jobs:run` con loop cron opcional y `--handle-schedules`; reutiliza el parser de `../schedules/`.
4. `autoRun` en la integración de Astro: iniciar/parar timers con el ciclo de vida del servidor, respetando `shouldAutoRun` y `disableScheduling`.
5. Endpoint `/api/flexicms-jobs/run` en el injector, con `jobs.access.run` y query params de Payload.

## Decisiones

- **D1 — `autoRun` vive en la integración de Astro, no en el core:** el core no arranca timers (usable en scripts/tests); la integración registra el loop al inicializarse en modo servidor. En build estático/serverless no se arranca (misma advertencia que Payload para Vercel).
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
4. Cierre transversal: `schedulePublish` de `specs/versions/` desbloqueado (V4.11)
