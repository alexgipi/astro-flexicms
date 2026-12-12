# Spec Jobs Queue — Queues — FlexiCMS

- **Referencia:** `../../../docs/jobs-queue/queues.mdx` (inspiración Payload, no implementación literal)
- **Ámbito:** la ejecución de jobs — `flexicms.jobs.run`/`runByID`, colas y orden de procesamiento, los cuatro disparadores (CLI, `autoRun`, endpoint, Local API) y el comportamiento multi-runner.
- **Última actualización:** 2026-12-11 (F1 + F2 + F3 + F4 + F5 endurecimiento del worker)
- **Estado:** implementado (DoD 1–8; F5 completa: loop `--cron` tolerante a fallos transitorios, validación única de entradas `autoRun`, override puntual `processingOrder` en `flexicms.jobs.run` —la opción muerta de `queue` se retiró con desviación documentada en R1—, troubleshooting canónico publicado en `docs-flexicms/jobs-queue/queues.md`, `schedulePublish` de `versions/` cableado al worker y **verificación live PG/Mongo en verde 2026-12-11** con `test/jobs-queue/live-adapters.int.spec.ts` —12 tests condicionales que detectaron y cerraron el bug del adapter PG `equals: null`→`IS NULL`, con caso permanente en `@flexicms/db/conformance`). F1 completa (runner core `flexicms.jobs.run`/`runByID`: recogida FIFO/`processingOrder`/`waitUntil`/`limit`/`where`, reintentos, cancelación entre tasks, exclusión por `concurrencyKey`, `deleteJobOnComplete`; `runner.int.spec.ts`), F2 completa (CLI `flexicms jobs:run` con `--queue`/`--limit`/`--cron`/`--all-queues`/`--handle-schedules`, IO y sleep inyectables; `packages/cli/tests/jobs-cli.test.ts`), F3 completa (endpoint `GET /api/flexicms-jobs/run` con `jobs.access.run` siempre evaluado y patrón `CRON_SECRET`, doble propósito con schedules) y F4 completa (`autoRun`/`shouldAutoRun` tipados y validados, tick en `@flexicms/core/jobs/auto-run`, timers en `@flexicms/astro/jobs/auto-run` arrancados por la integración en dev y exportados para entrypoints Node; `auto-run.int.spec.ts`). Evidencia: `pnpm test:jobs` 136/136 (124 memory + 12 live), CLI 41/41, typecheck core/astro/cli y build del template en verde.
- **Depende de:** `../jobs/spec.md` (colección, `jobs.access`), `../schedules/spec.md` (cron compartido, `handleSchedules`)

## Contexto

Hasta aquí todo es encolado; **una Queue es cómo se ejecuta**. Los jobs se agrupan por nombre de `queue` (default `'default'`) y el runner consulta `flexicms_jobs` por cola. En FlexiCMS el proceso principal es el servidor de Astro (no Next.js): `autoRun` corre **dentro del proceso de Astro** en el arranque de la integración; el CLI y el endpoint son procesos/invocaciones separadas.

## Requisitos

### R1 — Colas y orden de procesamiento

- Todo job tiene `queue` (default `'default'`); el runner ejecuta por cola: `{ queue, limit, where?, allQueues? }`.
- Orden default: **FIFO** (`createdAt`).
- `jobs.processingOrder?` en la config:

```ts
// string global
processingOrder?: string            // '-createdAt' = LIFO

// por cola
processingOrder?: {
  default?: string
  queues?: Record<string, string>   // { nightly: '-createdAt' }
}

// función (se evalúa al empezar cada cola)
processingOrder?: ({ queue }) => string
```

- Sintaxis de sort idéntica a la de `flexicms.find` (queries/sort).
- Override puntual por invocación: `processingOrder` como opción de `flexicms.jobs.run` (R4) — parity con `RunJobsArgs.processingOrder` de Payload; no se persiste por job, solo ordena la recogida de ese lote. **Desviación documentada:** las docs de Payload muestran esta opción en `payload.jobs.queue`, pero en su runtime es un no-op (el sort se resuelve en `run`); FlexiCMS la expone solo donde opera.

### R2 — Disparadores de ejecución

Cuatro vías (parity con Payload):

1. **Bin script CLI (recomendado en servidor dedicado):**

```sh
flexicms jobs:run                                    # cola default
flexicms jobs:run --queue myQueue --limit 15
flexicms jobs:run --cron "*/5 * * * *" --queue myQueue        # loop
flexicms jobs:run --cron "*/5 * * * *" --queue myQueue --handle-schedules
flexicms jobs:run --all-queues
```

   - Proceso separado del servidor Astro; `--handle-schedules` también ejecuta `handleSchedules` de esa cola (encolado + ejecución, como Payload).
   - En `@flexicms/cli` (`packages/cli/src/index.ts`), mismo dispatcher que `migrate:*`, IO inyectable.

2. **`autoRun` (alternativa en servidor dedicado):**

```ts
jobs: {
  autoRun?: Array<{
    cron: string        // mismo parser que schedule (../schedules/ D4)
    queue?: string       // default 'default'
    limit?: number
    disableScheduling?: boolean   // default false: también dispara handleSchedules
  }>
  shouldAutoRun?: (flexicms) => boolean | Promise<boolean>   // default true; evaluado en cada tick
}
```

   - Se arranca con la integración de Astro (`packages/astro/src/index.ts`) en dev; en un servidor Node standalone el entrypoint llama a `startAutoRun()` exportado por `@flexicms/astro` (los hooks de integración no cubren el servidor compilado). Solo en modo servidor persistente; en serverless se avisa y no arranca.
   - Doble propósito: ejecuta schedules (encola) + ejecuta jobs. `disableScheduling: true` lo limita a ejecutar.
   - **Prohibido en serverless** (misma advertencia que Payload): `autoRun` es para servidores long-running.
   - No encolar nada por sí solo: sin jobs encolados (manuales o por `schedule`), `autoRun` no hace nada.

3. **Endpoint REST (serverless):** `GET /api/flexicms-jobs/run?limit=10&queue=default&allQueues=true&disableScheduling=true` montado por la integración (`packages/astro/src/injector/api.ts`):
   - `limit` default 10; `queue` default `'default'`; `allQueues` ignora `queue`.
   - `disableScheduling=true` evita manejar schedules (por defecto el endpoint también maneja schedules, parity con Payload).
   - Para Vercel Cron/externos: `vercel.json` con `/api/flexicms-jobs/run`.

4. **Local API:** `flexicms.jobs.run({ queue?, limit?, allQueues?, where? })` y `flexicms.jobs.runByID({ id })`.

### R3 — `shouldAutoRun`

- Función opcional evaluada antes de cada tick de `autoRun`; `false` salta ese tick (patrón `ENABLE_JOB_WORKERS === 'true'` o single-node schedules: `HANDLE_SCHEDULES`).
- Default: `true`.
- `autoRun` también puede ser función `((flexicms) => Array | Promise<Array>)` (parity con Payload, para resolver dinámicamente).

### R4 — Runner: recogida y ejecución

- Query de recogida: jobs de la cola con `processing: false`, `waitUntil` pasado o nulo, orden según `processingOrder`, `limit` por lote.
- Por job: marcar `processing: true` → ejecutar task o workflow handler → éxito: `completedAt`, `deleteJobOnComplete` aplica; fallo: reintentos según `../tasks/spec.md` R5 (vuelta a `processing: false` con `totalTried + 1`, o `hasError` agotados).
- Cancelación comprobada entre tasks (`../jobs/spec.md` R6).
- Exclusión por `concurrencyKey` cuando `enableConcurrencyControl` está activo (`../workflows/spec.md` R7): keys en curso excluyen pending; en un lote con keys repetidas solo corre el primero, el resto vuelve a `processing: false`.
- Idempotencia de efectos externos: responsabilidad del autor del task (documentado, exigido por la doc de referencia).

### R5 — Access en la ejecución

- Endpoint `/api/flexicms-jobs/run` y `/api/flexicms-jobs/handle-schedules`: **siempre** evalúan `jobs.access.run` (`../jobs/spec.md` R4), default usuario autenticado.
- Patrón serverless documentado (parity con Payload): secret en env (`CRON_SECRET`) comprobado en el header `Authorization: Bearer <secret>` dentro de `jobs.access.run` custom — el contrato es que `access.run` recibe `req` suficiente para inspeccionar headers.
- Local API: evalúa solo con `overrideAccess: false`.
- CLI: corre en servidor con acceso directo (no evalúa access; parity con Payload bin scripts).

### R6 — Multi-runner sobre la misma cola

- **V1: un solo runner por cola.** El claiming atómico multi-worker de Payload (condiciones en el `UPDATE` del adapter) queda diferido como decisión de adapter-interface: exige un `updateJobs` atómico (o equivalente) en `@flexicms/db` y conformance.
- Documentar el caveat (mismo que la doc de Payload): un worker crasheado puede dejar un job en `processing: true`; no resetear el flag desde fuera sin confirmar que el worker murió.
- `runByID` ejecuta un job concreto independientemente de la cola.
- Trigger de reapertura de multi-worker: demanda real de N runners por cola → extender `adapter-interface` (nueva decisión, como `transactions`).

### R7 — Cola ↔ schedule: el nombre debe casar

- El runner solo ejecuta jobs de las colas que se le indican; un job encolado en `'reports'` con un runner de `'default'` no se ejecuta jamás.
- La doc de FlexiCMS debe incluir los troubleshooting canónicos de Payload (checklist de `schedule`+runner, mismatch de nombre de cola, `waitUntil` futuro, serverless sin `autoRun`), adaptados a la nomenclatura FlexiCMS.

## Definition of Done

1. ✅ `flexicms.jobs.run({ queue, limit, allQueues, where, processingOrder })` y `runByID({ id })` ejecutan jobs con FIFO default, `processingOrder` (string, por-cola y función) y override puntual por invocación (caller > config por cola > config default > `createdAt`; parity `RunJobsArgs.processingOrder` de Payload, test "run({ processingOrder }) override puntual"). La opción muerta de `jobs.queue` se retiró del contrato (desviación documentada en R1).
2. ✅ CLI `flexicms jobs:run` con flags `--queue`, `--limit`, `--cron`, `--all-queues`, `--handle-schedules` (proceso separado, IO y sleep inyectables, testeable). El loop `--cron` sobrevive a errores transitorios del tick: los reporta por `io.error` y continúa con la próxima ocurrencia. Evidencia: `packages/cli/src/index.ts` (`runJobsCLIWithCron`), `packages/cli/tests/jobs-cli.test.ts` (CLI 41/41).
3. ✅ `autoRun` + `shouldAutoRun` arrancados desde la integración de Astro en modo servidor persistente, con `disableScheduling` y la alternativa función `(flexicms) => array`. Las entradas devueltas por la forma función se revalidan con las mismas reglas que la forma array (`cron`/`queue`/`limit`/`disableScheduling`) vía `validateAutoRunEntry`. Evidencia: `packages/core/src/flexi/types.ts` (tipos reales), `config-helpers.ts` (validación compartida), `packages/core/src/jobs/auto-run.ts`, `packages/astro/src/jobs/auto-run.ts` (timers + detección serverless), `test/jobs-queue/auto-run.int.spec.ts` y `config-validation.unit.spec.ts`.
4. Endpoint `/api/flexicms-jobs/run` con `limit`/`queue`/`allQueues`/`disableScheduling`, `jobs.access.run` siempre evaluado, y patrón `CRON_SECRET` documentado y testeado. **Nota:** el manejo de schedules por defecto (`disableScheduling=false`) llega con `../schedules/`; el parámetro ya se acepta.
5. Runner: reintentos, cancelación entre tasks, `concurrencyKey` exclusión (con `enableConcurrencyControl`) y `deleteJobOnComplete` verificados por tests.
6. Multi-runner documentado como single-runner-per-queue en V1, con el caveat del worker crasheado y el trigger de reapertura. Documentado en este spec (R6) y `plan.md` D2.
7. ✅ Tests: `test/jobs-queue/runner.int.spec.ts`, `rest.int.spec.ts`, `auto-run.int.spec.ts` y `config-validation.unit.spec.ts` + `packages/cli/tests/jobs-cli.test.ts` en verde (el sufijo `*.int.spec.ts` es el patrón Vitest de la suite): `pnpm test:jobs` 136/136 (124 memory + 12 live) y CLI 41/41.
8. Fases de `tasks.md` marcadas; `- **Estado:**` de `plan.md` y `tasks.md` coincidente.

## Fuera de alcance

- Atomic job claiming multi-worker (R6, decisión futura de `adapter-interface`).
- `handleSchedules` como comportamiento (aquí solo su invocación desde CLI/`autoRun`/endpoint) → `../schedules/spec.md`.
- Admin UI para inspección de jobs (solo `jobsCollectionOverrides`, `../jobs/spec.md` R5).
- GraphQL.
