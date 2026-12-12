# Plan Jobs Queue — Tasks — FlexiCMS

- **Última actualización:** 2026-12-11
- **Estado:** ✅ Fases 1–5 completas. Fase 1 (contrato y validación, `test/jobs-queue/config-validation.unit.spec.ts`); Fase 2 (tipado compile-time vía `defineTask`, `tasks.typing.unit.spec.ts`); Fases 3–4 por el runner (`packages/core/src/jobs/runner.ts`, `../queues/` F1); Fase 5 (sub-tasks anidados) cerrada con la fábrica de invokers compartida (`createTaskInvokers`) y `test/jobs-queue/subtasks.int.spec.ts`. La generación con `interfaceName` (R9) quedó cerrada el 2026-12-12 con `../../typescript/generating-types/` R10 (interfaces en `flexicms-types.ts`, no `.d.ts` por task); junto con `../../local-api/spec.md` L36.
- **Referencia:** `../../../docs/jobs-queue/tasks.mdx`
- **Depende de:** `../jobs/spec.md` (persistencia de `taskStatus`), `../../fields/common/spec.md` (campos)

## Estado actual

- `JobsConfig` existe en `FlexiCmsConfig` (`packages/core/src/flexi/types.ts`: `TaskConfig`, `TaskHandler`, `TaskConcurrencyConfig`, `WorkflowConfig`, `ScheduleConfig`, `JobsAccessConfig`, `JobCancelledError`), aceptado por `defineConfig` y validado por `validateJobsConfig` (`packages/core/src/flexi/config-helpers.ts`) — F1 cerrada con `test/jobs-queue/config-validation.unit.spec.ts`.
- F2 cerrada: `TaskHandler`/`TaskConfig` son genéricos y el helper `defineTask` (`packages/core/src/jobs/define.ts`) tipa `input`/`output` del handler en compile-time desde `inputSchema`/`outputSchema` con los tipos condicionales de `packages/core/src/jobs/schema-types.ts` (R9). El slot `jobs.tasks` usa `TaskConfig<any, any>[]` para aceptar cualquier especialización. La generación con `interfaceName` la cerró `../../typescript/generating-types/` R10 (2026-12-12). Evidencia: `test/jobs-queue/tasks.typing.unit.spec.ts` y `test/typescript/fixtures/flexicms-types.ts`.
- F5 cerrada: el handler de un task recibe `tasks`/`inlineTask` (R7) desde la fábrica de invokers compartida `createTaskInvokers` (`packages/core/src/jobs/runner.ts`) — mismo motor, misma reanudación que los workflows (`executeTaskHandler` y `executeWorkflowHandler` la consumen); los invokers bajan a sub-tasks anidados y la persistencia re-lee `taskStatus` tras cada handler para no sobrescribir claves anidadas. `jobs.addParentToTaskLog: true` añade entries de log con `parentTaskSlug` (`JobLogEntry`). El tipado de los invokers usa el registro explícito (segundo argumento de `defineTask`/`defineWorkflow`, decisión D6 de `../workflows/plan.md`). Evidencia: `test/jobs-queue/subtasks.int.spec.ts` (8 tests) + bloque de invokers en `tasks.typing.unit.spec.ts`.
- La Local API (`packages/core/src/local-api/{types,operations,instance}.ts`) monta operaciones como funciones `(flexicms, args)` en `createFlexicms`; un runtime de tasks se montaría igual. Aún no existe ejecutor de tasks (F3).
- `req.flexicms` ya se inyecta en hooks/access (`packages/core/src/flexi/context.ts`, `buildHookRequest`).
- `specs/versions/spec.md` V4.11 exige un worker durable para `schedulePublish`: ya está cableado con el task interno `schedulePublish` resuelto por `jobs/registry.ts` y el worker de `../queues/` (evidencia: `test/versions/schedule-publish.int.spec.ts`).

## Enfoque

1. Introducir `JobsConfig` en `FlexiCmsConfig` con `tasks: TaskConfig[]` (y el hueco tipado para `workflows`, que rellena `../workflows/`).
2. Validar tasks en `validateConfig`: slug único (tasks ∪ workflows), schemas de campos válidos, `retries` bien formado.
3. Ejecutor de tasks: resolver handler, validar input contra `inputSchema` con la infra de campos existente, ejecutar, persistir output en `job.taskStatus`.
4. Motor de reintentos y restauración compartido (lo consume `../workflows/`): contador `totalTried`, `shouldRestore`, cache de outputs previos.
5. Sub-tasks `tasks`/`inlineTask` reutilizando el mismo motor con ids de invocación estables. ✔ Cerrado (F5): fábrica compartida `createTaskInvokers` consumida por workflows y tasks standalone; anidación arbitraria soportada.
6. Suite de tests Payload-style en `test/jobs-queue/` + scripts `pnpm test:jobs`.

## Decisiones

- **D1 — Nomenclatura Payload:** opciones y conceptos con parity (`slug`, `handler`, `inputSchema`, `outputSchema`, `retries`, `shouldRestore`, `onFail`, `onSuccess`); instancia/contexto siempre `flexicms` (`req.flexicms`), nunca `payload`.
- **D2 — Handlers inline only:** V1 sin handler file paths; la motivación de Payload es evitar bundling de Next.js, que no aplica (ver spec.md R8). Diferido explícito.
- **D3 — `outputSchema` tipa, no valida:** en runtime solo se valida el input. Parity con Payload (que solo tipa el output) y no depende de la generación de tipos, ya cerrada el 2026-12-12 por `../../typescript/generating-types/` (que cubre L36 sin cambiar este contrato).
- **D4 — Input validado al encolar y al ejecutar:** al encolar da feedback inmediato al caller; al ejecutar protege contra jobs encolados antes de un cambio de schema.
- **D5 — El motor de reintentos es del job, no del task:** un task aislado (sin workflow) se ejecuta desde un job cuyo flujo es "un solo task"; así `../workflows/` reutiliza el mismo mecanismo de restauración desde punto de fallo.

## Riesgos

- El tipado genérico de input/output desde `Field[]` puede ser complejo; si arrastra, se acepta `any` tipado en V1 con un TODO referenciando la generación de tipos (especificado en R9).
- Validar input con la infra de campos asume que los validadores existen fuera del ciclo de colecciones; verificar antes de asumir (`packages/core/src/flexi/` validación de `required`/tipos).
- `onFail`/`onSuccess` no deben enmascarar el error original del intento (se ejecutan después de persistir el estado de fallo, y sus propios errores se loguean sin abortar el job).
- El contract de `job` (JobDoc) se define en `../jobs/spec.md`; esta spec lo consume — coordinar el orden (tasks F1 no bloquea, pero F3 de ejecución sí).

## Orden sugerido

1. `../jobs/spec.md` (contrato de la colección y JobDoc) — en paralelo posible, pero F3 de esta spec necesita JobDoc
2. F1–F2 de esta spec (config + validación)
3. `../workflows/spec.md` (comparte motor de reintentos)
4. `../jobs/` → `../schedules/` → `../queues/`
