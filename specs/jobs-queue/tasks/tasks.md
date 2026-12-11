# Tasks Jobs Queue — Tasks — FlexiCMS

- **Estado:** pendiente. Ninguna fase iniciada.
- **Evidencias previstas:** `test/jobs-queue/tasks.spec.ts`, `test/jobs-queue/config-validation.spec.ts`, `pnpm --filter @flexicms/core typecheck`.

## Fase 1 — Contrato y validación de config

- [ ] Introducir `JobsConfig` con `tasks: TaskConfig[]` en `FlexiCmsConfig` (`packages/core/src/flexi/types.ts`) y aceptarlo en `defineConfig`.
- [ ] Tipar `TaskConfig`, `TaskHandler`, `TaskConcurrencyConfig` y `ScheduleConfig` (hueco tipado; `../schedules/` define el comportamiento).
- [ ] Validar en `validateConfig`: `slug` requerido y único entre `jobs.tasks` y `jobs.workflows`; `inputSchema`/`outputSchema` con tipos de campo soportados; `retries` bien formado (número ≥ 0 o `{ shouldRestore }`).
- [ ] Exportar `JobCancelledError` desde `@flexicms/core`.
- [ ] Test: config con slugs duplicados task/task y task/workflow rechazada; config válida aceptada.

## Fase 2 — Tipado input/output

- [ ] Derivar `input` del handler desde `inputSchema` y `output` desde `outputSchema` (tipos condicionales por tipo de campo).
- [ ] Respetar `interfaceName` (default `Task` + slug capitalizado) y `label`.
- [ ] Si la derivación completa no es viable en V1, degradar a `Record<string, unknown>` con TODO referenciando R9 y la generación de tipos global.
- [ ] Typecheck en verde: un task con `inputSchema` de `text` required acepta `{ title: string }` y rechaza tipos incorrectos en compile-time.

## Fase 3 — Ejecución del task

- [ ] Ejecutor de tasks en runtime: resolver handler por slug, validar input contra `inputSchema`, ejecutar, devolver/persistir `output` en `job.taskStatus` (persistencia según `../jobs/spec.md`).
- [ ] `req` con `req.flexicms` inyectado (patrón `buildHookRequest`).
- [ ] Validar input también al encolar (D4), con error claro al caller de `flexicms.jobs.queue`.
- [ ] Test integración: task de éxito persiste output; input inválido falla el intento sin ejecutar el handler.

## Fase 4 — Reintentos y restauración

- [ ] Motor de reintentos: `retries: number`, `0`, herencia de workflow (`undefined`), agotamiento → `hasError` + `error` con el mensaje lanzado.
- [ ] `retries.shouldRestore`: booleano (default `true` = restaurar output previo) y función `({ input }) => boolean`.
- [ ] `JobCancelledError` desde el handler cancela el job (sin reintentos, sin `onFail`, tasks posteriores no corren).
- [ ] `onFail` ejecutado tras persistir el fallo (errores de `onFail` se loguean sin abortar el job); `onSuccess` tras el éxito.
- [ ] Tests: reintento con contador `totalTried`; restauración de output previo con `shouldRestore: true`; re-ejecución con `false`; cancelación vía `JobCancelledError`.

## Fase 5 — Sub-tasks anidados

- [ ] Argumentos `tasks` (task registrado, tipado) e `inlineTask` (inline, sin tipar) en el handler de un task.
- [ ] Ids de invocación estables documentados y respetados por el motor de restauración.
- [ ] `jobs.addParentToTaskLog: true` incluye el task padre en el log (default `false`).
- [ ] Tests: sub-task registrado ejecuta y persiste; inline persiste en `taskStatus.inline`; restauración de sub-tasks tras fallo del padre.

## Fase 6 — Verificación

- [ ] Suite `test/jobs-queue/tasks.spec.ts` en verde (unit + integración con adapter memory).
- [ ] `pnpm --filter @flexicms/core typecheck` y `pnpm typecheck` en verde.
- [ ] Scripts `pnpm test:jobs*` registrados en `package.json` raíz (ver F6 de `../jobs/tasks.md` para el conjunto completo).
- [ ] Actualizar `specs/README.md` y este documento en el mismo commit al cerrar fases.
