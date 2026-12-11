# Tasks Jobs Queue — Jobs — FlexiCMS

- **Estado:** en curso. Fase 1 completa (tabla interna `flexicms_jobs`, tests en `test/jobs-queue/jobs-table.unit.spec.ts`); Fases 2–5 pendientes.
- **Evidencias:** `test/jobs-queue/jobs-table.unit.spec.ts` (F1, en verde). Previstas: `test/jobs-queue/jobs.int.spec.ts` (F2–F5), `pnpm --filter @flexicms/core typecheck`.

## Fase 1 — Colección interna

- [x] `JOBS_TABLE = 'flexicms_jobs'` y `ensureJobsTable(db)` con los campos de spec R1 (`taskSlug`/`workflowSlug`, `queue`, `input` json, `waitUntil` date, `processing`, `hasError`, `error`, `completedAt`, `totalTried`, `taskStatus` json, `log` json, `concurrencyKey` condicional). Evidencia: `packages/core/src/jobs/table.ts`; test `jobs-table.unit.spec.ts` "campos de spec".
- [x] Integrar en `ensureSchema` (`packages/core/src/collections.ts`) al estilo `ensureSessionsTable`. Evidencia: `collections.ts` (`ensureJobsTable(db, enableConcurrencyControl)` tras sessions).
- [x] Índice compuesto `queue`+`processing`+`waitUntil` (adapter via `ensureCompoundIndexes` o equivalente) para la query del runner; índice de `concurrencyKey` solo con `enableConcurrencyControl`. Evidencia: `jobs/table.ts` (`index: enableConcurrencyControl` en `concurrencyKey`); tests de índice compuesto y de condicionalidad.
- [x] `ensureJobsTable` idempotente y ejecutada en ambos adapters (PG `createTable`, Mongo equivalente). Evidencia: usa solo la interfaz estándar de adapter (`tableExists`/`createTable`/`ensureIndexes`/`ensureCompoundIndexes`), cubierta por `test:db-conformance`; idempotencia testeada con `MemoryDatabase`.
- [x] Test: la tabla existe tras `ensureSchema`; el REST genérico `/api/[col]` no la resuelve; no aparece en el Admin. Evidencia: `jobs-table.unit.spec.ts` (tabla creada, `getCollection` no la resuelve, no está en `config.collections`).

## Fase 2 — `flexicms.jobs.queue()`

- [ ] Montar `flexicms.jobs` en `createFlexicms` (wrappers `read`/`run`, `ensure()` perezoso) y añadirlo a la interface `FlexiCms` (`packages/core/src/local-api/types.ts`).
- [ ] `queue({ task? | workflow?, input, waitUntil?, queue?, log?, processingOrder?, req?, overrideAccess? })`: valida existencia del task/workflow, valida input contra `inputSchema`, persiste con `processing: false`, devuelve el JobDoc.
- [ ] `queue` default `'default'`; `deleteJobOnComplete` respetado al completar.
- [ ] `concurrencyKey` computada y persistida con `enableConcurrencyControl`; `supersedes` elimina pending con la misma key (nunca running).
- [ ] Disponible como `getFlexicms().jobs` y `req.flexicms.jobs`.
- [ ] Tests: encolado de task y de workflow; input inválido rechazado sin crear job; `waitUntil` y `log` persistidos; `deleteJobOnComplete` true/false.

## Fase 3 — Access control

- [ ] `jobs.access.queue/run/cancel` tipadas y con default usuario autenticado.
- [ ] Evaluación en Local API solo con `overrideAccess: false` (con `req` de `createLocalReq`).
- [ ] Documentar (y testear) que el CRUD genérico sobre `flexicms_jobs` no corre `jobs.access.*` y está desaconsejado.
- [ ] Tests: `overrideAccess: false` con user admin pasa; anónimo falla; `overrideAccess` default true no evalúa.

## Fase 4 — Cancelación

- [ ] `cancelByID({ id })` y `cancel({ where })` con `jobs.access.cancel` vía `overrideAccess: false`.
- [ ] Job en curso: el task actual completa, los posteriores no corren (check de cancelación entre tasks en el invoker de workflows).
- [ ] `JobCancelledError` desde handler cancela el job actual (integración con `../tasks/` F4).
- [ ] Tests: cancelar encolado; cancelar running (el task actual termina); cancel en lote con `where`; access denegado anónimo.

## Fase 5 — Inspección y overrides

- [ ] `jobsCollectionOverrides: ({ defaultJobsCollection }) => CollectionConfig` aplicado al shape interno antes de registrar.
- [ ] Con override `hidden: false` + `read` custom, la colección es visible read-only en el Admin; CRUD genérico sigue denegado por defecto.
- [ ] Inspección Local API documentada: `flexicms.findByID({ collection: 'flexicms_jobs', id, overrideAccess: true })`.
- [ ] Test: override expone lectura a admin; create/update/delete genéricos denegados.

## Fase 6 — Verificación

- [ ] `test/jobs-queue/jobs.int.spec.ts` (F2–F5) en verde (adapter memory).
- [ ] Typecheck core + raíz en verde.
- [ ] Scripts `pnpm test:jobs*` registrados (junto con las suites hermanas). Parcial: `pnpm test:jobs` ya registrado (F1).
- [ ] Actualizar `specs/README.md` y este documento en el mismo commit al cerrar fases.
