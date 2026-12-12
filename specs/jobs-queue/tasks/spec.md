# Spec Jobs Queue — Tasks — FlexiCMS

- **Referencia:** `../../../docs/jobs-queue/tasks.mdx` (inspiración Payload, no implementación literal)
- **Ámbito:** contrato de `TaskConfig`, el handler, reintentos, restauración y sub-tasks dentro del sistema de jobs de FlexiCMS.
- **Última actualización:** 2026-12-12 (cierre del tipado generado R9)
- **Estado:** ✅ Fases 1–5 completas. Fase 1 (contrato y validación); Fase 2 (tipado compile-time vía `defineTask`); Fases 3–4 por el runner (`packages/core/src/jobs/runner.ts`, `../queues/` F1): ejecución con `req.flexicms`, revalidación de input, reintentos con `totalTried`/`hasError`, `shouldRestore` (booleano y función), `onFail`/`onSuccess` y `JobCancelledError`. Fase 5 (sub-tasks `tasks`/`inlineTask` en handlers de task) cerrada con la fábrica de invokers compartida y `jobs.addParentToTaskLog` (`JobLogEntry.parentTaskSlug`) — tests en `test/jobs-queue/subtasks.int.spec.ts` y `tasks.typing.unit.spec.ts`. DoD cubierto: 1–9 (6 cerrado; 7 salvo cancelación→onFail, testeado que no corre). R9 (`.d.ts` con `interfaceName`) cerrado el 2026-12-12 por `../../typescript/generating-types/` R10: interfaces en `flexicms-types.ts`, ver `test/typescript/fixtures/flexicms-types.ts`.
- **Depende de:** `../../local-api/spec.md` (contexto `req.flexicms`), `../../fields/common/spec.md` (infraestructura de campos para `inputSchema`/`outputSchema`)

## Contexto

Un **Task** es una declaración de función con input y output fuertemente tipados que se registra en `jobs.tasks` de la config y se ejecuta de forma asíncrona mediante un Job (ver `../jobs/spec.md`). Los tasks existen para desacoplar trabajo caro o futuro del ciclo request/response. La API y la nomenclatura siguen a Payload (`docs/jobs-queue/tasks.mdx`) con las sustituciones canónicas de FlexiCMS: `flexicms` en vez de `payload`, `req.flexicms`, `getFlexicms()`.

## Requisitos

### R1 — `TaskConfig` y registro

Los tasks se definen en la clave nueva `jobs` de `FlexiCmsConfig` (`packages/core/src/flexi/types.ts`), dentro de `jobs.tasks: TaskConfig[]`:

```ts
export type TaskConfig = {
  /** Único entre tasks y workflows */
  slug: string
  /** Función que ejecuta la lógica. V1: solo funciones inline (ver R8) */
  handler: TaskHandler
  /** Campos de entrada; validan y tipan el input */
  inputSchema?: Field[]
  /** Campos de salida; tipan el output */
  outputSchema?: Field[]
  /** Nombre legible */
  label?: string
  /** Nombre de la interfaz generada; default "Task" + slug capitalizado */
  interfaceName?: string
  /** Se ejecuta si el task falla */
  onFail?: ({ input, job, req, error }) => Promise<void> | void
  /** Se ejecuta si el task tiene éxito */
  onSuccess?: ({ input, job, req, output }) => Promise<void> | void
  /** Reintentos: número o configuración de restauración (ver R4) */
  retries?: number | { shouldRestore?: boolean | ((args) => boolean) }
  /** Solo con jobs.enableConcurrencyControl (ver ../workflows/spec.md R7) */
  concurrency?: TaskConcurrencyConfig
  /** Encolado automático periódico (ver ../schedules/spec.md) */
  schedule?: ScheduleConfig[]
}
```

- `validateConfig` (`packages/core/src/flexi/config-helpers.ts`) debe validar: `slug` requerido, único entre `jobs.tasks` y `jobs.workflows`, y que `inputSchema`/`outputSchema` usen tipos de campo soportados por `@flexicms/core`.
- La validación de slugs falla en `defineConfig`, no en runtime de jobs.

### R2 — Handler

```ts
type TaskHandler = (args: {
  input: TInput          // tipado desde inputSchema
  job: JobDoc             // documento del job en curso (ver ../jobs/spec.md R1)
  req: RequestContext     // con req.flexicms inyectado
}) => Promise<{ output: TOutput }> | { output: TOutput }
```

- El handler corre **solo en el servidor**, cuando un runner recoge un Job que referencia este task.
- Debe devolver un objeto con la clave `output`, conforme a `outputSchema`.
- El `req` recibido lleva `req.flexicms` (instancia global, patrón `buildHookRequest` de `packages/core/src/flexi/context.ts`) y resuelve access como cualquier operación Local API.
- Un handler puede lanzar `Error` para fallar el intento (ver R5) o `JobCancelledError` para cancelar el job completo (ver R6).

### R3 — `inputSchema` / `outputSchema`

- Se reutiliza la infraestructura de campos existente (`packages/core/src/flexi/types.ts` `Field`): mismos tipos de campo que las colecciones (`text`, `number`, `email`, `date`, `checkbox`, `json`, `select`, `relationship`, …).
- El input se valida contra `inputSchema` **antes** de ejecutar el handler; un input inválido falla el intento con el error de validación en `job.error` sin consumir un intento más de lo que indique `retries`.
- `required: true` en un campo de `inputSchema` se aplica a la hora de encolar (`flexicms.jobs.queue`, `../jobs/spec.md`) y a la de ejecutar.
- `outputSchema` se usa para tipado y, en V1, no se valida estrictamente en runtime (decisión D3, ver `plan.md`).

### R4 — `retries` y restauración (`shouldRestore`)

- `retries: number` — número de reintentos del task si falla. `0` = sin reintentos.
- `undefined` — el task hereda el `retries` del workflow contenedor; si tampoco hay, no hay reintentos.
- Workflow con `retries: 0` anula cualquier `retries` de task (ver `../workflows/spec.md` R6).
- `retries.shouldRestore`:
  - `true` (default): si el task pasó anteriormente y el workflow se re-ejecuta, no se re-ejecuta; se devuelve el output cacheado del run previo.
  - `false`: el task se re-ejecuta aunque hubiera pasado, ignorando el máximo de reintentos.
  - función: recibe `({ input })` y su retorno booleano decide si se restaura.

### R5 — Semántica de fallo

1. El runner recoge el Job y ejecuta el handler con el input.
2. Éxito → el output se persiste en `job.taskStatus` y el flujo continúa.
3. El handler lanza `Error` → el intento falla:
   - quedan reintentos → el job vuelve a la cola (`processing: false`, `totalTried + 1`);
   - no quedan → el task y el job se marcan como fallidos (`hasError: true`, `error` con el mensaje).
- El mensaje del error lanzado se guarda tal cual en `job.error`/`job.log` para debugging; se exige mensajes descriptivos (guía de doc, no aserción).
- **Idempotencia**: los reintentos pueden ejecutar el task más de una vez; la doc de FlexiCMS advierte escribir handlers idempotentes. El contrato no la exige, la documenta.

### R6 — `JobCancelledError`

- Exportado desde `@flexicms/core`.
- Lanzarlo desde un handler de task o workflow **cancela el job completo** (no reintento): el job se marca cancelado, no se ejecutan tasks posteriores y `onFail` no corre.
- Es la vía dentro del handler para parar también jobs encolados por workflow (cancelación externa en `../jobs/spec.md` R6).

### R7 — Sub-tasks anidados (`tasks` / `inlineTask`)

Un handler de task puede ejecutar sub-tasks con los argumentos `tasks` e `inlineTask`:

```ts
handler: async ({ input, req, tasks, inlineTask }) => {
  await inlineTask('Sub Task 1', {
    task: () => ({ output: {} }),
  })
  await tasks.<otroTaskSlug>('Sub Task 2', { input: { message: 'hello' } })
  return { output: {} }
}
```

- `tasks.<slug>(id, { input })` ejecuta un task registrado en `jobs.tasks`, tipado con su propio `inputSchema`.
- `inlineTask(id, { task })` define la función inline; su resultado se guarda en `job.taskStatus` sin tipar (paridad con Payload: los datos de tasks inline no se tipan).
- El `id` de cada invocación debe ser estable entre re-ejecuciones (mismo rollo que en workflows, `../workflows/spec.md` R2).
- `jobs.addParentToTaskLog: true` (config de jobs) incluye el task padre en el log del job para observabilidad. Default `false`.

### R8 — Handlers como funciones (sin file paths)

- V1 acepta **solo handlers como funciones** en la config. Los string paths a ficheros (`handler: 'src/tasks/x.ts#export'`) de Payload **quedan fuera de alcance**: su motivación (evitar bundling de dependencias pesadas en Next.js) no aplica a FlexiCMS; el CLI y el worker importan la config directamente.
- Si se reabre la decisión, será una spec propia (trigger: workers desacoplados con build separado).

### R9 — Tipado generado

- `defineConfig` genera (o expone utilidades para generar) interfaces TypeScript de input/output por task a partir de `inputSchema`/`outputSchema`, con `interfaceName` configurable y default `Task` + slug capitalizado. Parity con la generación de tipos de Payload.
- **Cerrado (2026-12-12):** los tipos del handler siguen derivándose en compile-time vía tipos condicionales (`packages/core/src/jobs/schema-types.ts`) y la generación de interfaces vive en `../../typescript/generating-types/` (R10/D5: mismo `flexicms-types.ts`, no `.d.ts` por task). Evidencia: `SendEmailTask`/`SendEmailTaskOutput` en `test/typescript/fixtures/flexicms-types.ts` y `test/typescript/generate-types.unit.spec.ts`; `../../local-api/` L36 cerrado por la misma spec.

### R10 — `schedule` en tasks

- Un task puede declarar `schedule: ScheduleConfig[]` para encolarse periódicamente. El contrato completo vive en `../schedules/spec.md`; esta spec solo exige que `validateConfig` acepte la clave y que el scheduler trate los tasks como queueables.

## Definition of Done

1. `jobs.tasks` existe en `FlexiCmsConfig` y `validateConfig` valida slugs únicos (tasks ∪ workflows) y schemas de campos.
2. `TaskConfig`, `TaskHandler` y `JobCancelledError` exportados desde `@flexicms/core`, con `input`/`output` tipados desde los schemas.
3. El handler se ejecuta solo en servidor con `req.flexicms` inyectado; su `output` se persiste en `job.taskStatus`.
4. `retries` implementado con la semántica R4 (número, herencia de workflow, `0`, `shouldRestore` booleano y función).
5. Fallo de handler: reintentos según R5; agotados → `hasError`/`error` persistidos; `JobCancelledError` cancela sin reintentos.
6. Sub-tasks `tasks`/`inlineTask` funcionan dentro de un handler de task con ids estables y `addParentToTaskLog`.
7. `onFail`/`onSuccess` se ejecutan en los casos definidos (fallo/cancelación/éxito).
8. Tests: unit de validación de config y de `shouldRestore`, e integración de ejecución con reintentos en `test/jobs-queue/*.spec.ts` (ver `tasks.md`).
9. Las fases de `tasks.md` marcadas y `plan.md`/`tasks.md` con `- **Estado:**` coincidente.

## Fuera de alcance

- Handlers como string path (R8).
- Validación estricta en runtime de `outputSchema` (D3).
- Encolado (`flexicms.jobs.queue`), persistencia de jobs y `taskStatus` → `../jobs/spec.md`.
- Concurrency controls completos → `../workflows/spec.md` R7.
- Ejecución del scheduler/runner → `../schedules/spec.md` y `../queues/spec.md`.
- GraphQL (fuera de scope global del proyecto).
