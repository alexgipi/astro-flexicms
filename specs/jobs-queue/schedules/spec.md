# Spec Jobs Queue — Schedules — FlexiCMS

- **Referencia:** `../../../docs/jobs-queue/schedules.mdx` (inspiración Payload, no implementación literal)
- **Ámbito:** encolado periódico por cron (`schedule` en tasks/workflows), el lifecycle de scheduling (`beforeSchedule`/`afterSchedule`), el global de stats y `handleSchedules`.
- **Última actualización:** 2026-12-11 (implementación F1–F4 + cierre del DoD 5 vía `../queues/` F4)
- **Estado:** implementado (DoD 1–8; DoD 5 `autoRun` cerrado por `../queues/` F4, donde vive su contract).
- **Depende de:** `../jobs/spec.md` (encolado y access)

## Contexto

`schedule` encola Jobs recurrendo según una expresión cron. **Encolar ≠ ejecutar**: el schedule solo crea jobs según el cron; la ejecución es responsabilidad del runner (`../queues/spec.md`). Para un job único en el futuro existe `waitUntil` (`../jobs/spec.md` R3), que no es recurrente.

El scheduler es **pull-based**: alguien (bin script, `autoRun`, endpoint o Local API) debe invocar `handleSchedules()` para evaluar qué schedules vencen y encolar. En serverless esa invocación la dispara un cron externo.

## Requisitos

### R1 — `ScheduleConfig`

```ts
export type ScheduleConfig = {
  cron: string    // requerido; 5 campos estándar, 6º campo de segundos opcional
  queue: string   // requerido; cola donde se encola el job
  hooks?: {
    beforeSchedule?: (args: { queueable: Queueable; req: RequestContext }) => Promise<{
      shouldSchedule: boolean
      input?: Record<string, unknown>   // input dinámico
    }>
    afterSchedule?: (args: { queueable: Queueable; req: RequestContext }) => Promise<void>
  }
}
```

- Se declara en `jobs.tasks[i].schedule: ScheduleConfig[]` y `jobs.workflows[i].schedule: ScheduleConfig[]` (paridad con Payload: workflows también pueden ser scheduled).
- `validateConfig` valida: `cron` parseable, `queue` presente.
- Un task/workflow puede declarar varios schedules.

### R2 — Cron

- Formato estándar de 5 campos (min hora dom mes dow); 6º campo de **segundos** opcional (`'*/30 * * * * *'`).
- Parser cron dedicado (librería existente tipo `cron-parser`/`croner`, misma decisión para `autoRun` en `../queues/spec.md` — **una sola dependencia compartida**).
- Cálculo de "próxima ocurrencia" para `waitUntil` del job encolado.

### R3 — Lifecycle de scheduling

Cada invocación de `handleSchedules()`:

1. **Evaluación cron**: lee el global interno `flexicms_jobs_stats` (creado en `ensureSchema` como global interno, patrón de globals singleton) que guarda `lastScheduled` por schedule queueable; identifica los schedules vencidos.
2. **`beforeSchedule` (default)**: cuenta los jobs runnable/activos del mismo tipo encolados por el scheduler (`countRunnableOrActiveJobsForQueue`, exportada desde `@flexicms/core`); si existe alguno, **salta** el scheduling (previene duplicados). Hook custom puede devolver `{ shouldSchedule, input }` (permite overlapping, input dinámico).
3. **Encola** un job nuevo vía la misma operación interna de `flexicms.jobs.queue` con `waitUntil` = próxima ocurrencia del cron y `queue` del schedule.
4. **`afterSchedule` (default)**: actualiza `flexicms_jobs_stats.lastScheduled` para el queueable. Hook custom para logging/métricas.

- `Queueable` expone `{ taskConfig?, workflowConfig?, scheduleConfig }`.

### R4 — `handleSchedules()` y sus disparadores

La evaluación de schedules se ejecuta por cualquiera de estas vías (elige UNA por cola en producción para evitar duplicados):

- **Local API**: `await flexicms.jobs.handleSchedules({ queue?, req?, overrideAccess? })`.
- **Bin script** (servidor dedicado, recomendado): `flexicms jobs:handle-schedules --cron "* * * * *" [--queue <q> | --all-queues]` en `@flexicms/cli` (`packages/cli/src/index.ts`, patrón `MIGRATE_COMMANDS`).
- **Endpoint REST** (serverless): `GET /api/flexicms-jobs/handle-schedules?queue=<q>&allQueues=true` montado por la integración (`packages/astro/src/injector/api.ts`); **siempre** evalúa `jobs.access.run` (`../jobs/spec.md` R4).
- **`autoRun`** (config de jobs): cada entrada `autoRun` maneja por defecto los schedules de su cola (llama `handleSchedules` internamente); con `disableScheduling: true` solo ejecuta jobs y no toca schedules (ver `../queues/spec.md` R2).

### R5 — Anti-duplicados y coordinación multi-servidor

- El default `beforeSchedule` (R3.2) previene duplicados por tipo en la misma cola.
- Multi-servidor: solo un nodo debe manejar schedules por cola. Patrón recomendado con `shouldAutoRun` (ver `../queues/spec.md` R3) y variables de entorno (`HANDLE_SCHEDULES=true` en un nodo, `disableScheduling: true` en el resto); la doc de FlexiCMS lo ejemplifica (mismo patrón que la doc de Payload).
- El propio `flexicms_jobs_stats` (lastScheduled) es la fuente de verdad para "¿ya se encoló la ocurrencia de las 8:00?" — la evaluación es idempotente por ventana de cron.

### R6 — `waitUntil` vs `schedule`

- `schedule` = recurrencia automática (el scheduler re-encola en cada ocurrencia).
- `waitUntil` (opción de `flexicms.jobs.queue`) = job único futuro, se ejecuta una vez.
- El contrato exige que la doc de FlexiCMS distinga ambos con el mismo ejemplo canónico de la doc de Payload (publicar post a las 15:00 → `waitUntil`; digest diario → `schedule`).

## Definition of Done

1. ✅ `ScheduleConfig` aceptada en tasks y workflows, validada en `defineConfig`; cron de 5 y 6 campos soportado por un parser único compartido (`croner`, decisión D4) con `autoRun` — evidencia: `packages/core/src/jobs/cron.ts`, `config-validation.unit.spec.ts`.
2. ✅ Global interno `flexicms_jobs_stats` persistido (patrón globals interno, D5) con `lastScheduled` por queueable-key — evidencia: `packages/core/src/jobs/table.ts`, `ensureSchema`.
3. ✅ Lifecycle R3 completo: evaluación por stats, `beforeSchedule` default anti-duplicado con `countRunnableOrActiveJobsForQueue` exportada, encolado con `waitUntil` de la próxima ocurrencia, `afterSchedule` actualizando stats; hooks custom con `{ shouldSchedule, input }` — evidencia: `packages/core/src/jobs/scheduler.ts`, `schedules.int.spec.ts`.
4. ✅ `handleSchedules` accesible por Local API, endpoint `/api/flexicms-jobs/handle-schedules` (con `jobs.access.run`, D6) y CLI `flexicms jobs:handle-schedules` (flags `--cron`, `--queue`, `--all-queues`) — evidencia: `instance.ts`, `packages/astro/src/pages/api/flexicms-jobs/handle-schedules.ts`, `packages/cli/src/index.ts`.
5. ✅ `autoRun` dispara schedules de su cola por defecto; `disableScheduling: true` los desactiva — implementado en `../queues/` F4: `runAutoRunTick` (`packages/core/src/jobs/auto-run.ts`) y timers de `packages/astro/src/jobs/auto-run.ts`; evidencia: `test/jobs-queue/auto-run.int.spec.ts` ("tick por defecto encola...", "disableScheduling salta handleSchedules"). El endpoint `/api/flexicms-jobs/run` también cumple el doble propósito (test en `rest.int.spec.ts`).
6. ✅ Tests: `test/jobs-queue/schedules.int.spec.ts` — vencimiento por cron, anti-duplicado, input dinámico de hook, `allQueues`, idempotencia por ventana (13 tests; suite `pnpm test:jobs` en 104 con `auto-run.int.spec.ts`).
7. ✅ Fases de `tasks.md` marcadas; `- **Estado:**` de `plan.md` y `tasks.md` coincidente.
8. ✅ (añadido) El endpoint `/api/flexicms-jobs/run` de `../queues/` F3 completa su doble propósito pendiente: `disableScheduling=false` (default) también maneja schedules.

## Fuera de alcance

- Ejecución de los jobs encolados (`flexicms.jobs.run`, bin `jobs:run`, endpoint `/run`, `autoRun` como runner) → `../queues/spec.md`.
- `jobs.access.run`/`cancel`/`queue` → `../jobs/spec.md` R4.
- Grafos de scheduling distribuidos con locks cross-nodo (la coordinación multi-servidor es por patrón de config, paridad con Payload).
