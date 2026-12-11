# Plan Jobs Queue — Jobs — FlexiCMS

- **Última actualización:** 2026-12-11 (F5)
- **Estado:** ✅ Fases 1–5 completas. Fase 1 (tabla interna `flexicms_jobs`, tests en `test/jobs-queue/jobs-table.unit.spec.ts`); Fase 2 (`flexicms.jobs.queue()` y `deleteJobOnComplete` aplicado por el runner, `test/jobs-queue/runner.int.spec.ts`); Fase 3 (access control en `packages/core/src/jobs/access.ts`); Fase 4 (cancelación `cancel`/`cancelByID` con `cancelledAt`, `jobs.access.cancel`, integración de `JobCancelledError` y `registerDirectAccessNames` de la tabla); Fase 5 (`jobsCollectionOverrides`: registro read-only con `applyJobsCollectionOverrides` en `createFlexicms`, shape `DefaultJobsCollection`, skip genérico de `ensureSchema` para el slug interno y CRUD genérico denegado por defecto).
- **Referencia:** `../../../docs/jobs-queue/jobs.mdx`, `../../../docs/jobs-queue/overview.mdx` § Inspecting Jobs
- **Depende de:** `../tasks/spec.md`, `../workflows/spec.md`

## Estado actual

- La colección interna existe: `JOBS_TABLE = 'flexicms_jobs'` con `ensureJobsTable(db, enableConcurrencyControl)` (`packages/core/src/jobs/table.ts`), integrada en `ensureSchema` (`packages/core/src/collections.ts`) tras sessions, con índice compuesto `queue+processing+waitUntil` e índice de `concurrencyKey` condicional — F1 cerrada con `test/jobs-queue/jobs-table.unit.spec.ts`.
- `createFlexicms` (`packages/core/src/local-api/instance.ts`) monta operaciones como funciones `(flexicms, args)` con wrappers `read`/`run` — punto de montaje de `flexicms.jobs` (cerrado en F2).
- La interfaz `FlexiCms` (`packages/core/src/local-api/types.ts`) expone `jobs: FlexiCmsJobs` desde F2.
- REST: solo slugs de config; la tabla interna no recibe rutas automáticas (verificado por test: `getCollection` no la resuelve).
- F2 cerrada: `flexicms.jobs.queue()` montado en `createFlexicms` (`instance.ts`, `jobs: { queue: run(queueJobOperation) }`) con la interfaz `FlexiCmsJobs` en `local-api/types.ts` (`queue` por ahora; `run`/`cancel`/`handleSchedules` llegan con sus fases). Valida el target y su input reutilizando `validateFieldsData` (D3/D4), persiste el JobDoc y computa `concurrencyKey` con `supersedes` (workflows R7). Contratos `JobDoc`/`JobLogEntry`/`QueueJobOptions` en `packages/core/src/jobs/types.ts`. Evidencia: `test/jobs-queue/jobs.int.spec.ts` (10 tests).
- F3 cerrada: `evaluateJobsAccess` (`packages/core/src/jobs/access.ts`) evalúa `jobs.access.<op>` solo con `overrideAccess: false`, con default usuario autenticado (parity Payload) y `req` sintético patrón `createLocalReq` (`buildJobsAccessRequest`: `user`/`flexicms`/`config`/`context`). `queueJobOperation` la invoca antes de resolver/persistir; el helper queda listo para `run` (runner, `../queues/`) y `cancel` (F4). El CRUD genérico sobre `flexicms_jobs` no resuelve (`Unknown collection`, 404) — desaconsejado y testeado. Evidencia: `jobs.int.spec.ts`, describe "access control" (6 tests).
- Fix colateral verificado por la suite live Mongo: `ensureCompoundIndexes` de Mongo pasaba `unique: null` al driver (`flexicms_jobs` es el primer consumidor sin `unique`); la opción solo se envía cuando el índice la declara (`packages/db/src/mongo.ts`).
- F4 cerrada: `cancelJobByIDOperation`/`cancelJobOperation` (`packages/core/src/jobs/operations.ts`) marcan `cancelledAt` + log `state: 'cancelled'` con `jobs.access.cancel` vía `evaluateJobsAccess`; el campo `cancelledAt` (date, index) se añadió a la tabla con `ensureColumns` para instalaciones existentes. El runner (`packages/core/src/jobs/runner.ts`, `../queues/` F1) comprueba la cancelación entre tasks del invoker de workflows y no marca `completedAt` si el job se canceló durante el último task; `JobCancelledError` cancela sin reintentos ni `onFail`. `registerDirectAccessNames` registra `flexicms_jobs` (DoD 1). Evidencia: `jobs.int.spec.ts` (describe R6, 6 tests) + `runner.int.spec.ts`.
- El diff de migraciones del CLI usa `collectionSchemaFields`/`globalSchemaFields` (`packages/core/src/collections.ts`): decidir cómo entra `flexicms_jobs` en ese diff (ver Riesgos).
- F5 cerrada: `applyJobsCollectionOverrides` (`packages/core/src/jobs/collection.ts`) registra la colección devuelta por el override en `config.collections` (idempotente, slug `'flexicms_jobs'` obligatorio) al crear la instancia; `ensureSchema` salta la creación genérica de tabla para ese slug (`ensureJobsTable` sigue siendo la dueña) y `registerDirectAccessNames` deduplica. Defaults del shape (`buildDefaultJobsCollection`): `read` autenticado, create/update/delete `() => false`, `admin.hidden: true` — el override decide exponer. Evidencia: describe R5 en `test/jobs-queue/jobs.int.spec.ts` (6 tests).

## Enfoque

1. `JobsConfig` completo en `FlexiCmsConfig` (`access`, `jobsCollectionOverrides`, `deleteJobOnComplete`, `enableConcurrencyControl`, `addParentToTaskLog`, `processingOrder`, `autoRun`, `shouldAutoRun`, `tasks`, `workflows`) — cada spec consume su parte.
2. Colección interna: `JOBS_TABLE = 'flexicms_jobs'` con `ensureJobsTable(db)` llamada desde `ensureSchema`, al estilo sessions. Campos según spec R1. Índice compuesto para la query del runner (`queue` + `processing` + `waitUntil`).
3. `flexicms.jobs` montado en `createFlexicms`: `queue`, `run`, `runByID`, `cancel`, `cancelByID`, `handleSchedules` (comportamiento en specs hermanas).
4. Access: tres funciones `queue/run/cancel` con default autenticado; evaluadas solo con `overrideAccess: false` (Local API) o siempre en los endpoints REST (decisión de `../queues/`).
5. `jobsCollectionOverrides` como transformación del shape interno de la colección antes de registrarla (solo lectura Admin). ✔ Cerrado (F5).

## Decisiones

- **D1 — Tabla interna al estilo sessions, no `Collection` de config:** mantiene fuera del REST genérico, del Admin y del diff de migraciones de usuario; la creación/mantenimiento es responsabilidad de `ensureSchema`.
- **D2 — Nombre `flexicms_jobs`:** naming `flexicms_*` existente (`flexicms_sessions`, `flexicms_meta`). El global de stats será `flexicms_jobs_stats` (`../schedules/`). La doc de referencia usa `payload-jobs`; el nombre FlexiCMS es canónico en código y endpoints (`/api/flexicms-jobs/*`).
- **D3 — Validación de input al encolar y al ejecutar** (compartida con `../tasks/` D4): feedback inmediato + protección ante drift de schema.
- **D4 — `taskStatus` como JSON:** paridad con Payload (json field en `payload-jobs`); los adapters ya persisten json (JSONB PG / objeto Mongo).
- **D5 — `deleteJobOnComplete` con soporte de función:** parity con Payload (booleano o función `({ job }) => boolean`).
- **D6 — Endpoints con prefijo `flexicms-jobs`:** `/api/flexicms-jobs/run` y `/api/flexicms-jobs/handle-schedules` montados por la integración Astro (`packages/astro/src/injector/api.ts`), nunca `/api/payload-jobs`.

## Riesgos

- **Diff de migraciones:** el CLI genera migraciones desde `collectionSchemaFields`; una tabla interna fuera de ese flujo solo se sincroniza con `ensureSchema` (push), no con migraciones. Decisión: `flexicms_jobs` se crea/actualiza por `ensureSchema` (como sessions y globals); documentar en `../queues/` que la migración manual no aplica a la tabla interna.
- **Access por defecto autenticado** en endpoints `/run`: la doc de Payload usa el patrón `CRON_SECRET` para serverless; se recoge en `../queues/` R5. Aquí basta el default parity.
- `cancel` en curso no interrumpe el task actual: requiere check de cancelación entre tasks del motor de workflows — coordinar con `../workflows/` F2 (el invoker consulta el estado del job antes de cada task).
- El tipado de `input` por task/workflow (`flexicms.jobs.queue({ task: 'x', input })`) es genérico; puede requerir overload/sobre-carga de tipos por slug — ver F2.

## Orden sugerido

1. `../tasks/` F1 (config) — comparte `JobsConfig`
2. Esta spec F1–F2 (tabla interna + `flexicms.jobs.queue`)
3. `../workflows/` (consumen JobDoc/taskStatus)
4. `../schedules/` → `../queues/` (consumen run/handleSchedules)
