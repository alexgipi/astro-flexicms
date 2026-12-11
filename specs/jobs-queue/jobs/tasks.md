# Tasks Jobs Queue — Jobs — FlexiCMS

- **Estado:** ✅ Fases 1–5 completas. Fase 1 (tabla interna `flexicms_jobs`, `test/jobs-queue/jobs-table.unit.spec.ts`); Fase 2 (`flexicms.jobs.queue()` + `deleteJobOnComplete` aplicado por el runner, `test/jobs-queue/jobs.int.spec.ts` y `runner.int.spec.ts`); Fase 3 (access control `jobs.access.queue` vía `overrideAccess: false`); Fase 4 (cancelación `cancel`/`cancelByID` con `cancelledAt` + `jobs.access.cancel`); Fase 5 (`jobsCollectionOverrides` con exposición read-only en el Admin/REST y CRUD genérico denegado por defecto — describe R5 en `jobs.int.spec.ts`).
- **Evidencias:** `test/jobs-queue/jobs-table.unit.spec.ts` (F1), `test/jobs-queue/jobs.int.spec.ts` (F2+F3+F4+F5, 29 tests), `test/jobs-queue/runner.int.spec.ts` (F2 `deleteJobOnComplete`, F4 cancelación en curso), `pnpm --filter @flexicms/core typecheck` en verde.

## Fase 1 — Colección interna

- [x] `JOBS_TABLE = 'flexicms_jobs'` y `ensureJobsTable(db)` con los campos de spec R1 (`taskSlug`/`workflowSlug`, `queue`, `input` json, `waitUntil` date, `processing`, `hasError`, `error`, `completedAt`, `totalTried`, `taskStatus` json, `log` json, `concurrencyKey` condicional). Evidencia: `packages/core/src/jobs/table.ts`; test `jobs-table.unit.spec.ts` "campos de spec".
- [x] Integrar en `ensureSchema` (`packages/core/src/collections.ts`) al estilo `ensureSessionsTable`. Evidencia: `collections.ts` (`ensureJobsTable(db, enableConcurrencyControl)` tras sessions).
- [x] Índice compuesto `queue`+`processing`+`waitUntil` (adapter via `ensureCompoundIndexes` o equivalente) para la query del runner; índice de `concurrencyKey` solo con `enableConcurrencyControl`. Evidencia: `jobs/table.ts` (`index: enableConcurrencyControl` en `concurrencyKey`); tests de índice compuesto y de condicionalidad.
- [x] `ensureJobsTable` idempotente y ejecutada en ambos adapters (PG `createTable`, Mongo equivalente). Evidencia: usa solo la interfaz estándar de adapter (`tableExists`/`createTable`/`ensureIndexes`/`ensureCompoundIndexes`), cubierta por `test:db-conformance`; idempotencia testeada con `MemoryDatabase`. Fix posterior: `ensureCompoundIndexes` de Mongo pasaba `unique: null` y el driver lo rechaza — la opción solo se envía cuando el índice la declara (`packages/db/src/mongo.ts`); suites live Mongo (`mongodb-adapter/`, `transactions/`) re-verificadas en verde.
- [x] Test: la tabla existe tras `ensureSchema`; el REST genérico `/api/[col]` no la resuelve; no aparece en el Admin. Evidencia: `jobs-table.unit.spec.ts` (tabla creada, `getCollection` no la resuelve, no está en `config.collections`).

## Fase 2 — `flexicms.jobs.queue()`

- [x] Montar `flexicms.jobs` en `createFlexicms` (wrappers `read`/`run`, `ensure()` perezoso) y añadirlo a la interface `FlexiCms` (`packages/core/src/local-api/types.ts`). Evidencia: `instance.ts` (`jobs: { queue: run(queueJobOperation) }`) + `FlexiCmsJobs` en `local-api/types.ts` y exportada de `local-api/index.ts`.
- [x] `queue({ task? | workflow?, input, waitUntil?, queue?, log?, processingOrder?, req?, overrideAccess? })`: valida existencia del task/workflow, valida input contra `inputSchema`, persiste con `processing: false`, devuelve el JobDoc. Evidencia: `queueJobOperation` (`packages/core/src/jobs/operations.ts`) reutilizando `validateFieldsData` (D3/D4); tests "encola un task", "encola un workflow", "exige exactamente una de las claves", "rechaza un task/workflow inexistente sin crear el job", "valida el input al encolar".
- [x] `queue` default `'default'` (tests de encolado); `deleteJobOnComplete` queda pendiente del runner — se aplica al completar (`../queues/`), no al encolar; la config ya se acepta (F1).
- [x] `concurrencyKey` computada y persistida con `enableConcurrencyControl`; `supersedes` elimina pending con la misma key (nunca running, ni completados/fallidos). Evidencia: `computeConcurrencyKey` + bloque `supersedes` en `jobs/operations.ts`; tests "computa concurrencyKey solo con enableConcurrencyControl" y "supersedes elimina pending".
- [x] Disponible como `getFlexicms().jobs` y `req.flexicms.jobs`. Evidencia: `FlexiCmsRef = FlexiCms` (`flexi/context.ts`) hace disponible la interfaz completa en hooks/access; tests "está disponible como getFlexicms().jobs" y "req.flexicms.jobs desde hooks de colección".
- [x] `deleteJobOnComplete` true/false — aplicado al completar con éxito por el runner (`packages/core/src/jobs/runner.ts`, forma booleana y función `({ job }) => boolean`). Evidencia: `runner.int.spec.ts` ("deleteJobOnComplete true elimina el job al completar", "deleteJobOnComplete función decide por job").

## Fase 3 — Access control

- [x] `jobs.access.queue/run/cancel` tipadas (`JobsAccessConfig`, `packages/core/src/flexi/types.ts`) y con default usuario autenticado. Evidencia: `evaluateJobsAccess` (`packages/core/src/jobs/access.ts`) — sin access fn, `Boolean(req.user)` (parity Payload); el helper soporta `run`/`cancel` para el runner (F4/`../queues/`).
- [x] Evaluación en Local API solo con `overrideAccess: false` (con `req` sintético patrón `createLocalReq`: `buildJobsAccessRequest` expone `user`/`flexicms`/`config`/`context` desde el `req` de la operación). Evidencia: bloque access en `queueJobOperation` (`jobs/operations.ts`); tests "overrideAccess: false con user autenticado pasa el default", "jobs.access.queue custom: evalúa req.user y req.flexicms; false deniega", "jobs.access.queue async se espera", "overrideAccess default (true) no evalúa jobs.access.queue".
- [x] Documentar (y testear) que el CRUD genérico sobre `flexicms_jobs` no corre `jobs.access.*` y está desaconsejado. Evidencia: test "el CRUD genérico sobre flexicms_jobs no resuelve (desaconsejado, R4)" — la Local API lanza `Unknown collection` (404) porque la tabla no está en `config.collections`.
- [x] Tests: `overrideAccess: false` con user admin pasa; anónimo falla (403 antes de crear nada); `overrideAccess` default true no evalúa. Evidencia: describe "access control (R4, jobs F3)" en `jobs.int.spec.ts` (6 tests).

## Fase 4 — Cancelación

- [x] `cancelByID({ id })` y `cancel({ where })` con `jobs.access.cancel` vía `overrideAccess: false`. Evidencia: `cancelJobByIDOperation`/`cancelJobOperation` (`packages/core/src/jobs/operations.ts`), montadas en `instance.ts`; tests "jobs.access.cancel: default autenticado; anónimo deniega con 403" y "jobs.access.cancel custom recibe req.user".
- [x] Campo `cancelledAt` (date, index) en `flexicms_jobs` (extensión del contrato R1): distingue cancelación de fallo definitivo (`hasError`), entry de log `state: 'cancelled'` y exclusión de la recogida del runner. Evidencia: `jobs/table.ts` (con `ensureColumns` para tablas existentes); tests de `jobs-table.unit.spec.ts` ("campos de spec" incluye `cancelledAt`) y de `jobs.int.spec.ts`.
- [x] Job en curso: el task actual completa, los posteriores no corren (check de cancelación entre tasks en el invoker de workflows: `getFresh` antes de cada task, `JobCancelledSignal` interna en `packages/core/src/jobs/runner.ts`). Evidencia: `runner.int.spec.ts` "cancelar un job running: el task actual termina, los posteriores no corren"; además el runner no marca `completedAt` si el job se canceló durante el último task.
- [x] `JobCancelledError` desde handler cancela el job actual (integración con `../tasks/` F4). Evidencia: bloque en `runMarkedJob` (`runner.ts`): `cancelledAt` + log, sin reintentos ni `onFail`; test "JobCancelledError cancela sin reintentos ni onFail" en `runner.int.spec.ts`.
- [x] Tests: cancelar encolado; cancelar running (el task actual termina); cancel en lote con `where`; access denegado anónimo. Evidencia: describe "flexicms.jobs.cancel/cancelByID — R6 (jobs F4)" en `jobs.int.spec.ts` (6 tests) + cancelación running en `runner.int.spec.ts`.
- [x] DoD 1 (parcial final): `registerDirectAccessNames` registra `flexicms_jobs` para acceso directo (`flexicms.db.collections.flexicms_jobs` en Mongo). Evidencia: `packages/core/src/collections.ts`; test actualizado en `core/unit/direct-access-registration.unit.spec.ts`.

## Fase 5 — Inspección y overrides

- [x] `jobsCollectionOverrides: ({ defaultJobsCollection }) => CollectionConfig` aplicado al shape interno antes de registrar. Evidencia: `applyJobsCollectionOverrides` (`packages/core/src/jobs/collection.ts`) invocada al inicio de `createFlexicms` (antes del fingerprint, para que `ensureSchema` la vea); shape default en `buildDefaultJobsCollection` (mismos campos que `jobTableFields`, `read` autenticado, create/update/delete `() => false`, `admin.hidden: true`) y tipo `DefaultJobsCollection` (`flexi/types.ts`).
- [x] Con override `hidden: false` + `read` custom, la colección es visible read-only en el Admin; CRUD genérico sigue denegado por defecto. Evidencia: tests "override registra flexicms_jobs: find con read admin pasa; anónimo 403" y "create/update/delete genéricos siguen denegados por defecto (read-only)" (`jobs.int.spec.ts`, describe R5) — el Admin la lista desde `config.collections` con `admin.hidden: false`.
- [x] Inspección Local API documentada: `flexicms.findByID({ collection: 'flexicms_jobs', id, overrideAccess: true })` (spec R7; con override, `find`/`findByID` también resuelven con el access declarado).
- [x] Test: override expone lectura a admin; create/update/delete genéricos denegados. Evidencia: describe "jobsCollectionOverrides — R5 (jobs F5)" en `jobs.int.spec.ts` (6 tests: sin override no registra, shape del default, read custom + anónimo 403, CRUD denegado con job intacto, slug conservado, tabla sigue creada por `ensureJobsTable` — skip genérico idempotente en `ensureSchema`).

## Fase 6 — Verificación

- [x] `test/jobs-queue/jobs.int.spec.ts` (F2–F4) en verde (adapter memory).
- [x] Typecheck core + raíz en verde.
- [x] Scripts `pnpm test:jobs*` registrados (junto con las suites hermanas). `pnpm test:jobs` corre todo `test/jobs-queue/` (incluidas `runner.int.spec.ts`, `workflows.int.spec.ts`, `rest.int.spec.ts`).
- [x] Actualizar `specs/README.md` y este documento en el mismo commit al cerrar fases. Evidencia: este commit (F4: README, spec.md, plan.md, tasks.md de `jobs/` sincronizados).
