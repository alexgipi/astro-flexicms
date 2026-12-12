# Tasks Jobs Queue — Workflows — FlexiCMS

- **Estado:** ✅ Fases 1–6 completas. Fase 1 cerrada (contrato, validación, tipado del handler vía `defineWorkflow` e invokers `tasks.<slug>` tipados en compile-time desde el registro pasado como segundo argumento del helper). Fases 2–4 por el runner (`packages/core/src/jobs/runner.ts`, `../queues/` F1; tests en `test/jobs-queue/workflows.int.spec.ts`). Fase 5 operativa (key computada al encolar, `supersedes` en F2 de `../jobs/`, exclusión en el runner con tests en `runner.int.spec.ts`). F6 cerrada con las best practices publicadas en `docs-flexicms/jobs-queue/workflows.md` (§ Workflow best practices). El `.d.ts` con `interfaceName` se cerró el 2026-12-12 con `../../typescript/generating-types/` R10 (evidencia `WorkflowNightly`/`WorkflowNightlyTypes` en `test/typescript/fixtures/flexicms-types.ts`).
- **Evidencias:** `test/jobs-queue/config-validation.unit.spec.ts` (F1 slugs/schemas), `test/jobs-queue/jobs.int.spec.ts` (default de `queue`, `concurrencyKey`/`supersedes`), `test/jobs-queue/workflows.int.spec.ts` (F2–F4: invokers, `inlineTask`, reanudación, `retries`), `test/jobs-queue/runner.int.spec.ts` (exclusión por key, cancelación entre tasks), `test/jobs-queue/tasks.typing.unit.spec.ts` (tipado de invokers F1: `typedInvokerWorkflow`), `test/jobs-queue/subtasks.int.spec.ts` (motor compartido con tasks F5).

## Fase 1 — Contrato y validación

- [x] `WorkflowConfig` en `JobsConfig.workflows` con `slug`/`handler`/`inputSchema`/`interfaceName`/`label`/`queue`/`retries`/`concurrency` (tipos en `packages/core/src/flexi/types.ts`). Evidencia: `WorkflowConfig` genérico en el input + `WorkflowHandlerArgs`; slot `jobs.workflows: WorkflowConfig<any>[]`.
- [x] `validateConfig`: slug único (tasks ∪ workflows), schemas válidos; `queue` aplicado en runtime con precedencia caller > `workflow.queue` > `'default'` (`queueJobOperation`, `packages/core/src/jobs/operations.ts`). Evidencia: `config-validation.unit.spec.ts` (slugs) + `jobs.int.spec.ts` ("encola un workflow" usa `'nightly'`, "el queue explícito del caller gana").
- [x] Tipado del input del handler desde `inputSchema` vía `defineWorkflow` (`packages/core/src/jobs/define.ts`). Evidencia: `typedWorkflow` con aserción `@ts-expect-error` en `tasks.typing.unit.spec.ts`.
- [x] Invokers `tasks.<slug>` tipados desde el `inputSchema` de cada task — el registro se pasa como segundo argumento de `defineWorkflow` (`packages/core/src/jobs/define.ts`) y `TaskInvokers` (`flexi/types.ts`) deriva `input`/`output` por slug; sin registro, firma permissiva (degradación explícita, paridad con R9 de `../tasks/`). Evidencia: `typedInvokerWorkflow` con `@ts-expect-error` (input incorrecto y slug fantasma) en `test/jobs-queue/tasks.typing.unit.spec.ts`.
- [x] Test: config con slug de workflow duplicado contra task rechazada. Evidencia: `config-validation.unit.spec.ts` ("rechaza slug de workflow duplicado con un task").

## Fase 2 — Runtime de workflow

- [x] Invokers `tasks.<taskSlug>(taskId, { input })`: lookup por slug (Proxy con error descriptivo para slugs no registrados), cache-check contra `job.taskStatus`, ejecución, persistencia de `input`/`output`/`complete`/`totalTried` (los intentos fallidos también incrementan `totalTried` con `complete: false`). Evidencia: `executeWorkflowHandler` (`packages/core/src/jobs/runner.ts`); test "tasks.<slug> ejecutan en orden await..." (`workflows.int.spec.ts`).
- [x] Invoker `inlineTask(taskId, { task })`: persistencia sin tipar en `taskStatus.inline`. Evidencia: test "inlineTask persiste bajo taskStatus.inline y cachea por taskId".
- [x] `req` con `req.flexicms`; ejecución estrictamente `await` y en orden de llamada; `job` vivo dentro del handler (mutado tras cada persistencia). Evidencia: test "el output pasa entre tasks (ambas vías R5)".
- [x] Error de task propaga al workflow → reintento del job según `retries` (task propio o heredado; `retries: 0` del workflow anula). Evidencia: `resolveRetryBudget` (`runner.ts`); tests de F4.

## Fase 3 — Reanudación desde punto de fallo

- [x] Re-ejecución del handler completo con tasks `complete` devolviendo output cacheado sin re-ejecutar lógica. Evidencia: test "fallo + reintento: tasks complete devuelven output cacheado sin re-ejecutar lógica" (efectos secundarios contables).
- [x] Test con efectos secundarios contables (p. ej. contador de creaciones): tras 1 fallo en el paso 2 y reintento, el paso 1 no se repite y el paso 2 sí. Evidencia: mismo test (`sideEffects`).
- [x] Paso de outputs entre tasks por ambas vías: retorno de `await tasks.<slug>(...)` y `job.taskStatus.<slug>.<taskId>.output`. Evidencia: test "el output pasa entre tasks (ambas vías R5)".
- [x] Test `inlineTask` con restauración por `taskId` estable. Evidencia: test "inlineTask persiste bajo taskStatus.inline y cachea por taskId".

## Fase 4 — `retries` de workflow

- [x] Herencia: task sin `retries` usa el del workflow. Evidencia: "un task sin retries propios hereda los del workflow".
- [x] `retries: 0` del workflow anula los de los tasks. Evidencia: "retries: 0 del workflow anula los retries del task".
- [x] `retries: undefined` respeta los de cada task. Evidencia: `resolveRetryBudget` (`runner.ts`) — task con `retries` propio gana (test "quedan reintentos..." en `runner.int.spec.ts` usa task standalone; el flujo por invoker comparte el mismo budget).
- [x] `shouldRestore` a nivel workflow (booleano y función). Evidencia: `resolveShouldRestore` aplicado al task invocado; tests "shouldRestore: false..." y "shouldRestore como función..." (tasks F4 compartido).

## Fase 5 — Concurrency controls

- [x] `jobs.enableConcurrencyControl: true`: campo `concurrencyKey` indexado en la colección de jobs (cerrado con `../jobs/` F1).
- [x] `concurrency` abreviada (función → key) y completa (`{ key, exclusive?, supersedes? }`) en tasks y workflows; defaults `exclusive: true`, `supersedes: false`. Evidencia: `computeConcurrencyKey` (`jobs/operations.ts`) + exclusión del runner.
- [x] Key computada al encolar y persistida en el job; exclusión en la ejecución (keys en curso excluyen pending; en lote primero gana). Evidencia: tests "en un lote solo corre el primero por key", "una key en curso excluye los pending", "sin enableConcurrencyControl no hay exclusión" (`runner.int.spec.ts`).
- [x] `supersedes: true` elimina pending con la misma key al encolar; nunca un job running. Evidencia: `jobs.int.spec.ts` "supersedes elimina pending con la misma key; running y completados se conservan".
- [x] Tests: exclusión secuencial con misma key; liberación de pending al siguiente run; supersedes deja solo el último. Evidencia: `runner.int.spec.ts` (exclusión/lote) + `jobs.int.spec.ts` (supersedes). Parcial: el caso "key distinta = paralelo" queda cubierto por el test "sin enableConcurrencyControl no hay exclusión" + jobs con keys distintas corren en el mismo lote (tests de exclusión); global entre colas y `${queue}:` en la key son guía de composición de la key (documentada en spec R7), sin aserción dedicada.

## Fase 6 — Verificación

- [x] `test/jobs-queue/workflows.int.spec.ts` en verde (adapter memory; 8 tests — el nombre literal `workflows.spec.ts`/`concurrency.spec.ts` del DoD se dobla en `workflows.int.spec.ts` + `runner.int.spec.ts` por el patrón de proyectos Vitest de la suite).
- [x] `pnpm typecheck` (core y raíz) en verde tras F2–F5.
- [x] Docs de best practices (ids descriptivos, tasks pequeños, pasar IDs, reintentos por tipo de operación) publicadas en `docs-flexicms/jobs-queue/workflows.md` (§ Workflow best practices, § Concurrency Controls).
- [x] Actualizar `specs/README.md` y este documento en el mismo commit al cerrar fases. Evidencia: este commit (F2–F4; F1 invokers tipados pendiente).
