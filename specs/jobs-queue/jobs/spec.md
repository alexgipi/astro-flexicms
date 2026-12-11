# Spec Jobs Queue — Jobs — FlexiCMS

- **Referencia:** `../../../docs/jobs-queue/jobs.mdx` y `overview.mdx` § Inspecting Jobs (inspiración Payload, no implementación literal)
- **Ámbito:** la colección interna de jobs, la API `flexicms.jobs.*` (queue/run/cancel/handleSchedules), access control de las operaciones de jobs y la inspección de jobs.
- **Última actualización:** 2026-12-11 (F5)
- **Estado:** ✅ Fases 1–5 completas. F1 (tabla interna `flexicms_jobs` con tests); F2 (`flexicms.jobs.queue()` + `deleteJobOnComplete` aplicado por el runner); F3 (access control); F4 (cancelación `cancel`/`cancelByID` con campo `cancelledAt`, `jobs.access.cancel` e integración de `JobCancelledError`; `registerDirectAccessNames` registra la tabla); F5 (`jobsCollectionOverrides` con `applyJobsCollectionOverrides` al crear la instancia, shape default `DefaultJobsCollection` — read autenticado/escrituras denegadas/hidden — y `ensureSchema` saltando la creación genérica del slug interno). DoD 1–8 cubierto.
- **Depende de:** `../tasks/spec.md`, `../workflows/spec.md`

## Contexto

Un **Job** es la instancia individual de un task o workflow: el documento que se persiste, se encola, se ejecuta y se reintenta. Vive en una colección interna (`flexicms_jobs`) gestionada por FlexiCMS — no en `config.collections` — siguiendo el patrón de `flexicms_sessions` (`packages/core/src/auth/sessions.ts`): tabla interna creada en `ensureSchema` (`packages/core/src/collections.ts`), inaccesible al REST genérico.

Nomenclatura: `flexicms.jobs.queue()` (no `payload.jobs.queue`), `req.flexicms`, `getFlexicms()`. Los nombres de opciones (`overrideAccess`, `waitUntil`, `queue`) mantienen parity con Payload.

## Requisitos

### R1 — Colección interna `flexicms_jobs`

Creada en `ensureSchema` (junto a sessions/globals/version-stores), con campos:

| Campo | Tipo | Descripción |
| --- | --- | --- |
| `id` | ID del adapter | PK |
| `taskSlug` / `workflowSlug` | text | Referencia al task o workflow (exactamente uno de los dos) |
| `queue` | text | Nombre de cola; default `'default'` |
| `input` | json | El input proporcionado al encolar |
| `waitUntil` | date (index) | El job no se recoge hasta que pasa esta fecha; null = elegible ya |
| `processing` | boolean | true mientras corre |
| `hasError` | boolean | true si el job falló definitivamente |
| `error` | text | Mensaje del último error que falló el job |
| `completedAt` | date | null hasta completar |
| `totalTried` | number | Intentos ejecutados |
| `taskStatus` | json | Outputs por `(taskSlug, taskId)` (ver `../workflows/spec.md` R5) |
| `log` | json (array) | Entries `{ message, createdAt, state? }` |
| `concurrencyKey` | text (index) | Solo con `enableConcurrencyControl` (ver `../workflows/spec.md` R7) |
| `deletedAt` | date | Si `deleteJobOnComplete` lo usa o trash del proyecto |
| `cancelledAt` | date (index) | **Añadido en F4 (R6):** marca de cancelación — la ponen `cancel`/`cancelByID` y `JobCancelledError`; distingue la cancelación de un fallo definitivo (`hasError`) y excluye el job de la recogida del runner |

- **No aparece en `config.collections`** ni en el Admin; el REST genérico (`/api/[col]`) no la resuelve (solo resuelve slugs de config, como ya pasa con sessions).
- El CRUD directo sobre ella vía Local API está **desaconsejado y sin acceso genérico** (R4): las operaciones de jobs se hacen con `flexicms.jobs.*`.
- Índices: `queue`+`processing`+`waitUntil` para la query de recogida del runner; `concurrencyKey` condicional.

### R2 — `flexicms.jobs.queue()`

```ts
const job = await flexicms.jobs.queue({
  // exactamente uno de los dos
  task?: string
  workflow?: string
  input: TInput            // tipado desde el schema del task/workflow
  // opciones
  waitUntil?: Date         // ejecutar a partir de esta fecha
  queue?: string           // default 'default'
  log?: JobLogEntry[]       // metadata inicial de tracking
  processingOrder?: string // override puntual (ver ../queues/spec.md R1)
  // contexto
  req?: RequestContext
  overrideAccess?: boolean // default true (parity Local API)
})
```

- Valida que exista el task/workflow y que el input pase su `inputSchema` (`../tasks/spec.md` R3); en caso contrario lanza error al caller sin crear el job. El task interno `schedulePublish` de `versions/` V4.11 se resuelve desde `jobs/registry.ts` cuando algún collection/global habilita `versions.drafts.schedulePublish`; usa el slug reservado `schedulePublish` y no se declara en `jobs.tasks`.
- Persiste el job en `flexicms_jobs` con `processing: false` y devuelve el documento creado (incl. `id`).
- Si el task/workflow declara `concurrency` y `enableConcurrencyControl` está activo, calcula y persiste `concurrencyKey`; con `supersedes: true` elimina pending jobs con la misma key (ver `../workflows/spec.md` R7).
- Encolable desde cualquier código de servidor: hooks de colección/campo (vía `req.flexicms`), custom endpoints, middleware, server code con `getFlexicms()`.

### R3 — Opciones del job

- `waitUntil` — el job no se recoge hasta esa fecha/tiempo (jobs one-shot futuros; distinto de `schedule` que es recurrencia, `../schedules/spec.md`).
- `queue` — segmentación por grupos (`../queues/spec.md` R1).
- `log` — entries custom de debugging/tracking persistidas desde la creación.
- `jobs.deleteJobOnComplete?: boolean | ((args) => boolean)` (config de jobs): default `false` conserva el historial; `true` elimina el job al completarse con éxito (parity con Payload).

### R4 — Access control

- Config `jobs.access`:

```ts
jobs: {
  access: {
    queue?: ({ req }) => boolean | Promise<boolean>
    run?: ({ req }) => boolean | Promise<boolean>
    cancel?: ({ req }) => boolean | Promise<boolean>
  },
}
```

- Defaults: permiten usuarios autenticados (parity con Payload).
- Local API (`flexicms.jobs.queue/run/cancel`): solo evalúan `jobs.access.*` cuando se pasa `overrideAccess: false` (junto con `req` construido — patrón `createLocalReq` de la Local API existente).
- Los endpoints REST `/api/flexicms-jobs/run` y `/api/flexicms-jobs/handle-schedules` **siempre** evalúan `jobs.access.run` (ver `../queues/spec.md` R5).
- CRUD genérico sobre `flexicms_jobs` (Local API): corre access de colección cuando `overrideAccess: false`, pero **queda desaconsejado** — no ejecuta las operaciones de jobs ni `jobs.access.*`.

### R5 — `jobsCollectionOverrides`

Parity con `jobsCollectionOverrides` de Payload para exponer lectura en el Admin:

```ts
jobs: {
  jobsCollectionOverrides: ({ defaultJobsCollection }) => ({
    ...defaultJobsCollection,
    access: { ...defaultJobsCollection.access, read: ({ req }) => Boolean(req.user?.roles?.includes('admin')) },
    admin: { ...defaultJobsCollection.admin, hidden: false },
  }),
}
```

- Con el override, la colección se registra con ese shape para inspección read-only; create/update/delete genéricos siguen denegados por defecto.
- `defaultJobsCollection` expone el shape interno (fields/access/admin) para extenderlo.
- **Implementación (F5):** `applyJobsCollectionOverrides` (`packages/core/src/jobs/collection.ts`) corre al crear la instancia (`createFlexicms`); el slug `'flexicms_jobs'` es obligatorio en el resultado; `ensureSchema` salta la creación genérica de la tabla (la sigue creando/sincronizando `ensureJobsTable`) y `registerDirectAccessNames` deduplica el nombre. Caveat: con override, el diff de migraciones del CLI ve la colección, pero como sus campos provienen del mismo `jobTableFields` no hay drift — la tabla interna se sincroniza por push, no por migraciones (D1).

### R6 — Cancelación

- `flexicms.jobs.cancelByID({ id })` cancela un job encolado o en curso. Un job finalizado (completado/fallido/cancelado) no se puede cancelar; la cancelación persiste `cancelledAt` + entry de log `state: 'cancelled'`.
- `flexicms.jobs.cancel({ where })` cancela en lote con una query `Where` (misma sintaxis que `flexicms.find`); los finalizados que casan la query se ignoran.
- Job en curso: el task actual termina de ejecutar; **ningún task posterior corre** (el invoker de workflows comprueba la cancelación entre tasks, `packages/core/src/jobs/runner.ts`).
- Job encolado: no se ejecuta (la query de recogida del runner excluye `cancelledAt`).
- Desde dentro de un handler: `throw new JobCancelledError('...')` (`../tasks/spec.md` R6) — cancela sin reintentos ni `onFail`.
- Cancelación respeta `jobs.access.cancel` con `overrideAccess: false` (default autenticado).

### R7 — Estado del job e inspección

- Cada job documento expone los campos de R1; `completedAt`, `hasError`, `taskStatus`, `log` son la fuente de estado.
- Inspección server-side con la Local API y override de access activo:

```ts
const job = await flexicms.findByID({ collection: 'flexicms_jobs', id, overrideAccess: true })
```

- Lectura Admin solo vía R5. La doc advierte: job data puede contener inputs/outputs/errores sensibles — preferir read-only para admins de confianza.

### R8 — Registro en la instancia global

- `flexicms.jobs` se monta en `createFlexicms` (`packages/core/src/local-api/instance.ts`) con el patrón de wrappers existente (`read`/`run`): `queue`, `run` (contract en `../queues/spec.md`), `runByID`, `cancel`, `cancelByID`, `handleSchedules` (contract en `../schedules/spec.md`).
- Disponible como `getFlexicms().jobs` y `req.flexicms.jobs` en hooks, access y custom endpoints.

## Definition of Done

1. `flexicms_jobs` creada por `ensureSchema` con los campos de R1 (incl. `cancelledAt`, F4) e índices de recogida; no aparece en `config.collections`, Admin ni REST genérico; la versión Mongo registra nombre directo (`registerDirectAccessNames`, testeado en `test/core/unit/direct-access-registration.unit.spec.ts`).
2. `flexicms.jobs.queue()` encola tasks y workflows con validación de schema al encolar, `waitUntil`, `queue`, `log`, `concurrencyKey` (con `supersedes`) y `deleteJobOnComplete` (aplicado al completar por el runner, `packages/core/src/jobs/runner.ts`).
3. `flexicms.jobs.cancel/cancelByID` cancelan encolados y en curso (sin tasks posteriores), con `jobs.access.cancel` vía `overrideAccess: false`. Implementado y testeado (`jobs.int.spec.ts` describe R6, `runner.int.spec.ts` cancelación entre tasks).
4. `jobs.access.queue/run/cancel` con defaults autenticados y evaluación solo con `overrideAccess: false` en Local API; el endpoint `/api/flexicms-jobs/run` evalúa `run` siempre (`../queues/` F3).
5. `jobsCollectionOverrides` permite exposición read-only en el Admin manteniendo CRUD genérico denegado. Cerrado (F5): `applyJobsCollectionOverrides` (`packages/core/src/jobs/collection.ts`) + describe R5 en `test/jobs-queue/jobs.int.spec.ts` (6 tests).
6. `flexicms.jobs` accesible desde `getFlexicms()` y `req.flexicms.jobs`.
7. Tests: `test/jobs-queue/jobs.int.spec.ts` + `jobs-table.unit.spec.ts` + `runner.int.spec.ts` (encolado, validación, access, cancelación, deleteJobOnComplete) en verde.
8. Fases de `tasks.md` marcadas; `- **Estado:**` de `plan.md` y `tasks.md` coincidente.

## Fuera de alcance

- Ejecución del runner (`flexicms.jobs.run`, endpoints, CLI) → `../queues/spec.md`.
- Scheduler de cron (`handleSchedules` como comportamiento, stats global) → `../schedules/spec.md`.
- Semántica de tasks/workflows y `taskStatus` → `../tasks/spec.md` y `../workflows/spec.md`.
- GraphQL.
