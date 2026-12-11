# Tasks Jobs Queue — Workflows — FlexiCMS

- **Estado:** en curso. Fase 1 casi completa (contrato, validación y tipado del handler vía `defineWorkflow` implementados y testeados; default de `queue` en runtime aplicado por `flexicms.jobs.queue`; falta tipado de invokers, que llega con el runtime de la Fase 2); Fases 2–5 pendientes.
- **Evidencias:** `test/jobs-queue/config-validation.unit.spec.ts` (slugs/schemas, compartida con tasks F1), `test/jobs-queue/tasks.typing.unit.spec.ts` (`typedWorkflow`, tipado compile-time del handler), `test/jobs-queue/jobs.int.spec.ts` (default de `queue`). Previstas: `test/jobs-queue/workflows.spec.ts`, `test/jobs-queue/concurrency.spec.ts`.

## Fase 1 — Contrato y validación

- [x] `WorkflowConfig` en `JobsConfig.workflows` con `slug`/`handler`/`inputSchema`/`interfaceName`/`label`/`queue`/`retries`/`concurrency` (tipos en `packages/core/src/flexi/types.ts`). Evidencia: `WorkflowConfig` genérico en el input + `WorkflowHandlerArgs`; slot `jobs.workflows: WorkflowConfig<any>[]`.
- [x] `validateConfig`: slug único (tasks ∪ workflows), schemas válidos; `queue` aplicado en runtime con precedencia caller > `workflow.queue` > `'default'` (`queueJobOperation`, `packages/core/src/jobs/operations.ts`). Evidencia: `config-validation.unit.spec.ts` (slugs) + `jobs.int.spec.ts` ("encola un workflow" usa `'nightly'`, "el queue explícito del caller gana").
- [x] Tipado del input del handler desde `inputSchema` vía `defineWorkflow` (`packages/core/src/jobs/define.ts`). Evidencia: `typedWorkflow` con aserción `@ts-expect-error` en `tasks.typing.unit.spec.ts`.
- [ ] Invokers `tasks.<slug>` tipados desde el `inputSchema` de cada task — requiere el registro de tasks en el tipado del workflow; llega con el runtime de la Fase 2 (se documenta en `plan.md`).
- [x] Test: config con slug de workflow duplicado contra task rechazada. Evidencia: `config-validation.unit.spec.ts` ("rechaza slug de workflow duplicado con un task").

## Fase 2 — Runtime de workflow

- [ ] Invokers `tasks.<taskSlug>(taskId, { input })`: lookup por slug, cache-check contra `job.taskStatus`, ejecución, persistencia de `input`/`output`/`complete`/`totalTried`.
- [ ] Invoker `inlineTask(taskId, { task })`: persistencia sin tipar en `taskStatus.inline`.
- [ ] `req` con `req.flexicms`; ejecución estrictamente `await` y en orden de llamada.
- [ ] Error de task propaga al workflow → reintento del job según `retries` (task propio o heredado).

## Fase 3 — Reanudación desde punto de fallo

- [ ] Re-ejecución del handler completo con tasks `complete` devolviendo output cacheado sin re-ejecutar lógica.
- [ ] Test con efectos secundarios contables (p. ej. contador de creaciones): tras 1 fallo en el paso 2 y reintento, el paso 1 no se repite y el paso 2 sí.
- [ ] Paso de outputs entre tasks por ambas vías: retorno de `await tasks.<slug>(...)` y `job.taskStatus.<slug>.<taskId>.output`.
- [ ] Test `inlineTask` con restauración por `taskId` estable.

## Fase 4 — `retries` de workflow

- [ ] Herencia: task sin `retries` usa el del workflow.
- [ ] `retries: 0` del workflow anula los de los tasks.
- [ ] `retries: undefined` respeta los de cada task.
- [ ] `shouldRestore` a nivel workflow (booleano y función).
- [ ] Tests por cada caso.

## Fase 5 — Concurrency controls

- [ ] `jobs.enableConcurrencyControl: true`: campo `concurrencyKey` indexado en la colección de jobs (coordinar con `../jobs/` F1) y aviso de migración.
- [ ] `concurrency` abreviada (función → key) y completa (`{ key, exclusive?, supersedes? }`) en tasks y workflows; defaults `exclusive: true`, `supersedes: false`.
- [ ] Key computada al encolar y persistida en el job (ejecución de la exclusión en `../queues/`).
- [ ] `supersedes: true` elimina pending con la misma key al encolar; nunca un job running.
- [ ] Tests: exclusión secuencial con misma key; liberación de pending al siguiente run; supersedes deja solo el último; key distinta = paralelo; global entre colas y `${queue}:` para por-cola.

## Fase 6 — Verificación

- [ ] `test/jobs-queue/workflows.spec.ts` y `test/jobs-queue/concurrency.spec.ts` en verde (adapter memory; casos live con PG/Mongo si aplica el patrón de otras suites).
- [ ] `pnpm typecheck` (core y raíz) en verde.
- [ ] Docs de best practices (ids descriptivos, tasks pequeños, pasar IDs, reintentos por tipo de operación) reflejadas en la doc de FlexiCMS cuando exista.
- [ ] Actualizar `specs/README.md` y este documento en el mismo commit al cerrar fases.
