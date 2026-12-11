# Tasks Jobs Queue — Tasks — FlexiCMS

- **Estado:** en curso. Fase 1 completa (contrato y validación, tests en `test/jobs-queue/config-validation.unit.spec.ts`); Fase 2 completa (tipado compile-time vía `defineTask`, tests en `test/jobs-queue/tasks.typing.unit.spec.ts`); Fases 3–6 pendientes.
- **Evidencias:** `test/jobs-queue/config-validation.unit.spec.ts` (F1), `test/jobs-queue/tasks.typing.unit.spec.ts` (F2, con aserciones `@ts-expect-error` verificadas por `pnpm typecheck`), `pnpm --filter @flexicms/core typecheck` en verde. Previstas: `test/jobs-queue/tasks.int.spec.ts` (F3–F5).

## Fase 1 — Contrato y validación de config

- [x] Introducir `JobsConfig` con `tasks: TaskConfig[]` en `FlexiCmsConfig` (`packages/core/src/flexi/types.ts`) y aceptarlo en `defineConfig`. Evidencia: `jobs?: JobsConfig` en `FlexiCmsConfig` (types.ts).
- [x] Tipar `TaskConfig`, `TaskHandler`, `TaskConcurrencyConfig` (alias del `ConcurrencyConfig` compartido) y `ScheduleConfig` (hueco tipado; `../schedules/` define el comportamiento). Evidencia: `flexi/types.ts` + exports en `flexi/index.ts`.
- [x] Validar en `validateConfig`: `slug` requerido y único entre `jobs.tasks` y `jobs.workflows`; `inputSchema`/`outputSchema` con tipos de campo soportados; `retries` bien formado (número ≥ 0 o `{ shouldRestore }`). Evidencia: `validateJobsConfig` (`flexi/config-helpers.ts`).
- [x] Exportar `JobCancelledError` desde `@flexicms/core`. Evidencia: `flexi/index.ts`.
- [x] Test: config con slugs duplicados task/task y task/workflow rechazada; config válida aceptada. Evidencia: `config-validation.unit.spec.ts` (12 tests en verde, cubre también workflows F1-slugs).

## Fase 2 — Tipado input/output

- [x] Derivar `input` del handler desde `inputSchema` y `output` desde `outputSchema` (tipos condicionales por tipo de campo). Evidencia: `packages/core/src/jobs/schema-types.ts` (`FieldValue`/`FieldsToTS`/`TaskInputFrom`/`TaskOutputFrom`) + helper `defineTask` (`packages/core/src/jobs/define.ts`); test `tasks.typing.unit.spec.ts` (input tipado en handler, derivación recursiva de `group`/`array`, output tipado desde `outputSchema`).
- [ ] Respetar `interfaceName` (default `Task` + slug capitalizado) y `label` — la generación de ficheros `.d.ts` queda diferida a la generación de tipos global (`spec.md` R9, `../../local-api/spec.md` L36); `defineTask` preserva ambas claves para ese generador (test de passthrough en `tasks.typing.unit.spec.ts`).
- [x] Degradación explícita: sin `inputSchema` el handler recibe `Record<string, unknown>`, sin `outputSchema` devuelve `{ output: unknown }`; `json`/`richText`/`blocks` → `unknown` (TODO R9 documentado en `schema-types.ts`). Evidencia: `untypedTask` en `tasks.typing.unit.spec.ts`.
- [x] Typecheck en verde: un task con `inputSchema` de `text` required acepta `{ title: string }` y rechaza tipos incorrectos en compile-time. Evidencia: aserciones `@ts-expect-error` en `tasks.typing.unit.spec.ts`, verificadas por `pnpm typecheck` (el tsconfig raíz incluye `test/`); `pnpm --filter @flexicms/core typecheck` sin errores.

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

- [ ] Suite `test/jobs-queue/tasks.int.spec.ts` en verde (integración con adapter memory); `test/jobs-queue/config-validation.unit.spec.ts` ya en verde (F1).
- [ ] `pnpm --filter @flexicms/core typecheck` y `pnpm typecheck` en verde.
- [ ] Scripts `pnpm test:jobs*` registrados en `package.json` raíz (ver F6 de `../jobs/tasks.md` para el conjunto completo).
- [ ] Actualizar `specs/README.md` y este documento en el mismo commit al cerrar fases.
