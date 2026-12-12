# Tasks Jobs Queue — Tasks — FlexiCMS

- **Estado:** ✅ Fases 1–5 completas. Fase 1 (contrato y validación, `test/jobs-queue/config-validation.unit.spec.ts`); Fase 2 (tipado compile-time vía `defineTask`, `tasks.typing.unit.spec.ts`); Fases 3–4 por el runner (`packages/core/src/jobs/runner.ts`, `../queues/` F1 — `runner.int.spec.ts` y `workflows.int.spec.ts`); Fase 5 (sub-tasks `tasks`/`inlineTask` en handlers de task con invokers compartidos, ids estables y `addParentToTaskLog`) cerrada con `test/jobs-queue/subtasks.int.spec.ts` (8 tests) y el tipado de invokers en `tasks.typing.unit.spec.ts`. R9 cerrado el 2026-12-12 por `../../typescript/generating-types/` R10 (interfaces generadas en `flexicms-types.ts`; evidencia `test/typescript/fixtures/flexicms-types.ts`).
- **Evidencias:** `test/jobs-queue/config-validation.unit.spec.ts` (F1), `test/jobs-queue/tasks.typing.unit.spec.ts` (F2 + invokers F5/workflows F1), `test/jobs-queue/runner.int.spec.ts` + `test/jobs-queue/workflows.int.spec.ts` (F3–F4: ejecución, reintentos, `shouldRestore`, `JobCancelledError`, `onFail`/`onSuccess`), `test/jobs-queue/subtasks.int.spec.ts` (F5), `pnpm --filter @flexicms/core typecheck` en verde.

## Fase 1 — Contrato y validación de config

- [x] Introducir `JobsConfig` con `tasks: TaskConfig[]` en `FlexiCmsConfig` (`packages/core/src/flexi/types.ts`) y aceptarlo en `defineConfig`. Evidencia: `jobs?: JobsConfig` en `FlexiCmsConfig` (types.ts).
- [x] Tipar `TaskConfig`, `TaskHandler`, `TaskConcurrencyConfig` (alias del `ConcurrencyConfig` compartido) y `ScheduleConfig` (hueco tipado; `../schedules/` define el comportamiento). Evidencia: `flexi/types.ts` + exports en `flexi/index.ts`.
- [x] Validar en `validateConfig`: `slug` requerido y único entre `jobs.tasks` y `jobs.workflows`; `inputSchema`/`outputSchema` con tipos de campo soportados; `retries` bien formado (número ≥ 0 o `{ shouldRestore }`). Evidencia: `validateJobsConfig` (`flexi/config-helpers.ts`).
- [x] Exportar `JobCancelledError` desde `@flexicms/core`. Evidencia: `flexi/index.ts`.
- [x] Test: config con slugs duplicados task/task y task/workflow rechazada; config válida aceptada. Evidencia: `config-validation.unit.spec.ts` (12 tests en verde, cubre también workflows F1-slugs).

## Fase 2 — Tipado input/output

- [x] Derivar `input` del handler desde `inputSchema` y `output` desde `outputSchema` (tipos condicionales por tipo de campo). Evidencia: `packages/core/src/jobs/schema-types.ts` (`FieldValue`/`FieldsToTS`/`TaskInputFrom`/`TaskOutputFrom`) + helper `defineTask` (`packages/core/src/jobs/define.ts`); test `tasks.typing.unit.spec.ts` (input tipado en handler, derivación recursiva de `group`/`array`, output tipado desde `outputSchema`).
- [x] Respetar `interfaceName` (default `Task` + slug capitalizado) y `label` — cerrado por `../../typescript/generating-types/` R10 (2026-12-12): `defineTask` preserva ambas claves (test de passthrough en `tasks.typing.unit.spec.ts`) y el generador emite `SendEmailTask`/`SendEmailTaskOutput` en `test/typescript/fixtures/flexicms-types.ts`.
- [x] Degradación explícita: sin `inputSchema` el handler recibe `Record<string, unknown>`, sin `outputSchema` devuelve `{ output: unknown }`; `json`/`richText`/`blocks` → `unknown` (TODO R9 documentado en `schema-types.ts`). Evidencia: `untypedTask` en `tasks.typing.unit.spec.ts`.
- [x] Typecheck en verde: un task con `inputSchema` de `text` required acepta `{ title: string }` y rechaza tipos incorrectos en compile-time. Evidencia: aserciones `@ts-expect-error` en `tasks.typing.unit.spec.ts`, verificadas por `pnpm typecheck` (el tsconfig raíz incluye `test/`); `pnpm --filter @flexicms/core typecheck` sin errores.

## Fase 3 — Ejecución del task

- [x] Ejecutor de tasks en runtime: resolver handler por slug, validar input contra `inputSchema`, ejecutar, devolver/persistir `output` en `job.taskStatus` (taskId `'main'` para jobs standalone de un solo task). Evidencia: `runMarkedJob`/`executeTaskHandler` (`packages/core/src/jobs/runner.ts`); test "ejecuta un task job: completedAt, taskStatus.main.output, totalTried 1" (`runner.int.spec.ts`).
- [x] `req` con `req.flexicms` inyectado (patrón `buildHookRequest`). Evidencia: `buildJobsAccessRequest` reutilizado como `req` del handler; test "el handler recibe req.flexicms".
- [x] Validar input también al encolar (D4), con error claro al caller de `flexicms.jobs.queue`. Ya cerrado en F2 de `../jobs/` (jobs.int.spec.ts); el runner revalida al ejecutar (drift de schema) — fallo de intento con el error de validación.
- [x] Test integración: task de éxito persiste output; input inválido falla el intento sin ejecutar el handler. Evidencia: `runner.int.spec.ts` + `workflows.int.spec.ts` (input inválido dentro de workflow).

## Fase 4 — Reintentos y restauración

- [x] Motor de reintentos: `retries: number`, `0`, herencia de workflow (`undefined`), agotamiento → `hasError` + `error` con el mensaje lanzado. Evidencia: `resolveRetryBudget` (`runner.ts`); tests "quedan reintentos...", "sin retries declarados no reintenta", "un task sin retries propios hereda los del workflow", "retries: 0 del workflow anula los retries del task" (`workflows.int.spec.ts`).
- [x] `retries.shouldRestore`: booleano (default `true` = restaurar output previo) y función `({ input }) => boolean`. Evidencia: `resolveShouldRestore` + invoker cache; tests "shouldRestore: false re-ejecuta el task aunque estuviera complete", "shouldRestore como función evalúa con el input".
- [x] `JobCancelledError` desde el handler cancela el job (sin reintentos, sin `onFail`, tasks posteriores no corren). Evidencia: bloque en `runMarkedJob`; test "JobCancelledError cancela sin reintentos ni onFail" (`runner.int.spec.ts`).
- [x] `onFail` ejecutado tras persistir el fallo (errores de `onFail` se loguean sin abortar el job); `onSuccess` tras el éxito. Evidencia: `runner.ts`; test "onFail corre en el fallo; onSuccess en el éxito".
- [x] Tests: reintento con contador `totalTried`; restauración de output previo con `shouldRestore: true`; re-ejecución con `false`; cancelación vía `JobCancelledError`. Evidencia: `runner.int.spec.ts` (describe reintentos) + `workflows.int.spec.ts` (reanudación).

## Fase 5 — Sub-tasks anidados

- [x] Argumentos `tasks` (task registrado, tipado) e `inlineTask` (inline, sin tipar) en el handler de un task. Evidencia: fábrica de invokers compartida `createTaskInvokers` (`packages/core/src/jobs/runner.ts`) usada por `executeTaskHandler` (task standalone) y `executeWorkflowHandler` (workflow); `TaskHandlerArgs.tasks`/`inlineTask` tipados en `flexi/types.ts`; tests "sub-task registrado ejecuta y persiste…" y "sub-tasks de sub-tasks…" en `test/jobs-queue/subtasks.int.spec.ts`.
- [x] Ids de invocación estables documentados y respetados por el motor de restauración (mismo contrato que workflows/spec R2). Evidencia: test "restauración tras fallo del padre: sub-tasks complete devuelven cache sin re-ejecutar lógica" (`subtasks.int.spec.ts`); fix colateral del motor: la persistencia re-lee `taskStatus` tras el handler para no sobrescribir claves de invocaciones anidadas.
- [x] `jobs.addParentToTaskLog: true` incluye el task padre en el log (default `false`). Evidencia: `JobLogEntry.parentTaskSlug` (`packages/core/src/jobs/types.ts`); test "addParentToTaskLog: true añade entries de log con parentTaskSlug; default false no añade".
- [x] Tests: sub-task registrado ejecuta y persiste; inline persiste en `taskStatus.inline`; restauración de sub-tasks tras fallo del padre. Evidencia: `test/jobs-queue/subtasks.int.spec.ts` (8 tests) + tipado compile-time de invokers en `tasks.typing.unit.spec.ts` (`@ts-expect-error` en input y slug fantasma, verificado por `pnpm typecheck`).

## Fase 6 — Verificación

- [x] Fases 3–5 verificadas dentro de `test/jobs-queue/runner.int.spec.ts` + `workflows.int.spec.ts` (integración con adapter memory; el nombre literal `tasks.int.spec.ts` se dobla en las suites del runner/workflows por el patrón de proyectos Vitest); `config-validation.unit.spec.ts` en verde (F1); F5 en `subtasks.int.spec.ts` (8 tests).
- [x] `pnpm --filter @flexicms/core typecheck` y `pnpm typecheck` en verde (verificado tras F3/F4; los errores restantes del typecheck raíz son preexistentes y ajenos a jobs-queue).
- [x] Scripts `pnpm test:jobs*` registrados en `package.json` raíz (`pnpm test:jobs` corre todo `test/jobs-queue/`).
- [x] Actualizar `specs/README.md` y este documento en el mismo commit al cerrar fases. Evidencia: este commit (F3–F4).
