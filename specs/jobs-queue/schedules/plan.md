# Plan Jobs Queue — Schedules — FlexiCMS

- **Última actualización:** 2026-12-11 (implementación F1–F4 + cierre del disparador `autoRun` vía `../queues/` F4 + user docs + verificación live)
- **Estado:** implementado: F1–F4 completas (parser `croner`, stats `flexicms_jobs_stats`, lifecycle R3, disparadores Local API + endpoint + CLI) y el disparador `autoRun` cerrado por `../queues/` F4 (`runAutoRunTick` en `@flexicms/core/jobs/auto-run` + timers en `@flexicms/astro/jobs/auto-run`; `disableScheduling` salta `handleSchedules`). User docs publicadas en `docs-flexicms/jobs-queue/schedules.md`, incluida la distinción `schedule` (recurrente) vs `waitUntil` (único). **Casos live PG/Mongo en verde 2026-12-11** (`live-adapters.int.spec.ts` de `../queues/`: `handleSchedules` encola el vencido y la segunda pasada salta por idempotencia de ventana/anti-duplicado sobre ambos motores).
- **Referencia:** `../../../docs/jobs-queue/schedules.mdx`
- **Depende de:** `../jobs/spec.md`

## Estado actual

- No existe scheduler, parser cron ni global de stats. La config no tiene `jobs`.
- Precedente de global interno: `ensureSchema` crea tablas de globals con fila única `id: slug` y defaults (`packages/core/src/collections.ts` líneas ~353); `flexicms_jobs_stats` seguiría ese patrón (tabla interna de global, no en `config.globals`).
- CLI: `packages/cli/src/index.ts` con dispatch de comandos literal (`MIGRATE_COMMANDS`); añadir `jobs:handle-schedules`/`jobs:run` al mismo dispatcher.
- Endpoints: montados por la integración Astro en `packages/astro/src/injector/api.ts` (`injectRoute`).

## Enfoque

1. `ScheduleConfig` + validación (cron parseable, `queue` requerido) sobre `jobs.tasks/workflows`.
2. Parser cron compartido (única dependencia, usada también por `autoRun` de `../queues/`): evaluar "¿hay ocurrencia vencida desde `lastScheduled`?" y calcular la próxima para `waitUntil`.
3. `flexicms_jobs_stats` como tabla interna de global con `lastScheduled[<queueable-key>]`.
4. `handleSchedules()` (core) con el lifecycle de la spec R3; expuesto como Local API op, endpoint REST y subcomando CLI.
5. ✅ `autoRun` integra la llamada (comportamiento completo en `../queues/` F4: tick que llama `handleSchedules` salvo `disableScheduling` y luego `run`).

## Decisiones

- **D1 — Scheduler pull-based, no timers internos:** nada corre solo; cada disparador (CLI, cron externo, `autoRun`) invoca `handleSchedules`. Paridad con Payload y único viable en serverless.
- **D2 — Idempotencia por ventana:** la fuente de verdad es `lastScheduled` en el global; reinvocar `handleSchedules` no duplica la ocurrencia ya encolada. Complementa (no sustituye) el `beforeSchedule` default anti-runnable.
- **D3 — `countRunnableOrActiveJobsForQueue` exportada:** la usa el hook default y los hooks custom; misma firma que Payload (`queue`, `req`, `taskSlug?`, `workflowSlug?`, `onlyScheduled`).
- **D4 — Una sola librería de cron** para `schedule`, `autoRun` y los flags `--cron` de CLI: evitar dos parsers con semánticas distintas (ej. `croner` soporta 5/6 campos y próxima-ocurrencia).
- **D5 — Stats como global interno, no `config.globals`:** invisible en Admin/REST, creada en `ensureSchema` como tabla fila-única; mismo patrón de naming `flexicms_*` (D2 de `../jobs/plan.md`).
- **D6 — Endpoint evalúa `jobs.access.run`:** parity con Payload (`/handle-schedules` usa `run`, no un access propio).

## Riesgos

- Dos nodos ejecutando `handleSchedules` a la vez pueden duplicar en el instante antes de escribir stats: aceptado (Payload igual); el default `beforeSchedule` mitigá el 99% (el duplicado runnable salta la próxima ventana). Documentar coordinación por config (R5).
- El `waitUntil` del job encolado debe ser la **próxima** ocurrencia, no la vencida histórica: si el scheduler estuvo parado días, no encolar en el pasado — una ocurrencia por invocación (paridad con el comportamiento descrito en la doc).
- `lastScheduled` por queueable-key necesita una clave estable (p. ej. `${task|workflow}:${slug}:${index}`): cualquier cambio de orden en el array `schedule` la invalida; aceptar y documentar.
- Los hooks custom que ignoran `countRunnableOrActiveJobsForQueue` pueden duplicar: es elección del autor (mismo contrato que Payload).

## Orden sugerido

1. `../jobs/` F1–F2 (colección + encolado interno)
2. Esta spec completa
3. `../queues/` (el runner consume `waitUntil`/`queue` ya encolados; `autoRun` dispara `handleSchedules`)
