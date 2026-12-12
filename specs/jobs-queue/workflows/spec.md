# Spec Jobs Queue — Workflows — FlexiCMS

- **Referencia:** `../../../docs/jobs-queue/workflows.mdx` (inspiración Payload, no implementación literal)
- **Ámbito:** `WorkflowConfig`, ordenación de tasks con reanudación desde el punto de fallo, `inlineTask` y concurrency controls.
- **Última actualización:** 2026-12-12 (cierre del tipado generado R10)
- **Estado:** ✅ Fases 1–6 completas. F1 cerrada: contrato, validación, tipado del handler vía `defineWorkflow` y **tipado compile-time de invokers** — el registro de tasks se pasa como segundo argumento del helper y `tasks.<slug>` deriva `input`/`output` del `inputSchema`/`outputSchema` de cada task (`TaskInvokers`, `flexi/types.ts`); sin registro degrada a firma permissiva. Fases 2–4 por el runner (`packages/core/src/jobs/runner.ts`, `../queues/` F1): invokers runtime, reanudación desde punto de fallo, `retries` de workflow; Fase 5 (concurrency) operativa con exclusión en el runner. F6 cerrada con las best practices publicadas en `docs-flexicms/jobs-queue/workflows.md` (§ Workflow best practices). Tests en `test/jobs-queue/workflows.int.spec.ts`, tipado en `tasks.typing.unit.spec.ts`. El `.d.ts` con `interfaceName` quedó cerrado el 2026-12-12 por `../../typescript/generating-types/` R10 (interfaces de workflow en `flexicms-types.ts`; evidencia `test/typescript/fixtures/flexicms-types.ts` y `test/typescript/generate-types.unit.spec.ts`).
- **Depende de:** `../tasks/spec.md` (motor de tasks/reintentos), `../jobs/spec.md` (JobDoc y `taskStatus`)

## Contexto

Un **Workflow** combina varios tasks en un orden declarado en su `handler` y se re-ejecuta **desde el punto de fallo**: el handler entero se re-corre, pero los tasks ya completados devuelven su output cacheado sin volver a ejecutar su lógica. La nomenclatura sigue a Payload (`runTask`/`tasks`, `inlineTask`, `taskStatus`) con `req.flexicms`/`flexicms` en lugar de `payload`.

## Requisitos

### R1 — `WorkflowConfig` y registro

Los workflows se definen en `jobs.workflows: WorkflowConfig[]`:

```ts
export type WorkflowConfig = {
  /** Único entre tasks y workflows */
  slug: string
  handler: WorkflowHandler
  inputSchema?: Field[]
  interfaceName?: string   // default "Workflow" + slug capitalizado
  label?: string
  /** Cola a la que se encola el job del workflow; default 'default' */
  queue?: string
  retries?: number | { shouldRestore?: boolean | ((args) => boolean) }
  concurrency?: WorkflowConcurrencyConfig   // solo con jobs.enableConcurrencyControl (R7)
}
```

- Mismas reglas de validación que los tasks: `slug` único (tasks ∪ workflows), schemas de campos válidos, tipado de input/output desde `inputSchema`.
- **Sin `outputSchema`** en workflows (parity con Payload: los workflows no declaran output; su resultado son los outputs de sus tasks).

### R2 — `WorkflowHandler` y ejecución de tasks

```ts
type WorkflowHandler = (args: {
  job: JobDoc
  tasks: TaskInvokers   // tipados por task slug
  inlineTask: InlineTaskInvoker
  req: RequestContext   // con req.flexicms
}) => Promise<void> | void
```

- Los tasks se ejecutan con `await tasks.<taskSlug>(taskId, { input })`, donde `taskId` es un **id de invocación** asignado por el autor del workflow que debe ser **estable entre re-ejecuciones** (es la clave de cacheo en `job.taskStatus`).
- `tasks.<slug>` está tipado: el input se tipa desde el `inputSchema` del task invocado.
- Invocar un task es obligatoriamente `await`: el orden de ejecución es el orden de las llamadas.
- El workflow falla si un task falla y no quedan reintentos (ver `../tasks/spec.md` R4–R5 para la semántica por task).

### R3 — Reanudación desde el punto de fallo

- Si un task del workflow falla y el job se reintenta, **todo el `handler` se re-ejecuta**.
- Los tasks con `taskId` que ya constan como `complete` en `job.taskStatus` **no vuelven a ejecutar su handler**: la invocación devuelve el output cacheado y persistido.
- La re-ejecución continúa desde el task que falló en adelante; ningún task anterior repite efectos secundarios.
- Este comportamiento es la razón de ser de los workflows y debe estar verificado por test explícito (DoD 4).

### R4 — `inlineTask`

- `inlineTask(taskId, { task: async ({ req }) => ({ output }) })` define la lógica inline, sin registro previo.
- El output se persiste en `job.taskStatus.inline[taskId]` **sin tipar** (no hay schema del que derivar tipos), igual que en Payload.
- Goza de la misma reanudación/cacheo que los tasks registrados: `taskId` estable.

### R5 — `taskStatus`

Estructura persistida en el job (ver `../jobs/spec.md` R1):

```ts
job.taskStatus = {
  [taskSlug]: {
    [taskId]: {
      input: unknown        // el input pasado en la invocación
      output: unknown        // el output devuelto
      complete: boolean
      totalTried: number
    },
  },
}
```

- Accesible dentro del handler como `job.taskStatus.<slug>.<taskId>.output` para pasar datos entre tasks.
- El retorno de `await tasks.<slug>(...)` es `{ output }` — vía equivalente a leer `taskStatus`.

### R6 — `retries` a nivel de workflow

- `retries: N` en el workflow limita los reintentos del job completo; un task sin `retries` propio hereda N.
- `retries: 0` en el workflow **anula** cualquier `retries` de tasks: el workflow falla en el primer fallo.
- `undefined` (default): el workflow respeta el `retries` que cada task dicte.
- `shouldRestore` sigue las mismas reglas que `../tasks/spec.md` R4 y aplica también a la restauración de tasks dentro del workflow.

### R7 — Concurrency controls

Protegen contra race conditions cuando varios jobs operan sobre el mismo recurso (p. ej. crear+editar rápida del mismo documento encadena dos jobs que lo procesan a la vez).

- `jobs.enableConcurrencyControl: true` (a nivel de `jobs`) habilita la feature:
  - añade el campo `concurrencyKey` (indexado) al schema de la colección de jobs (`../jobs/spec.md` R1);
  - puede requerir migración según el adapter (aviso al inicializar, como hace `indexes` R5.2).
- Por task o workflow, `concurrency` acepta dos formas:

```ts
// Abreviada: función → key. exclusive: true, supersedes: false
concurrency: ({ input }) => `sync:${input.documentId}`

// Completa
concurrency: {
  key: ({ input, queue }) => `my-key:${input.resourceId}`
  exclusive?: boolean   // default true: un solo job con esa key a la vez
  supersedes?: boolean  // default false: borrar pending jobs antiguos con esa key
}
```

- **Exclusive**: al ejecutar, el runner consulta los `concurrencyKey` en curso y excluye del lote los pending con key ocupada; si en un mismo lote caen varios con la misma key, solo corre el primero (por orden de creación) y los demás vuelven a `processing: false` para el siguiente run. Resultado: con la misma key, secuencial, nunca paralelo; nada se pierde.
- **Supersedes** (`true`): al encolar un job nuevo se eliminan los **pending** (no running) con la misma key. Un job running completa con normalidad y el nuevo espera.
- **Global por defecto**: la key aplica entre colas (un job `sync:doc1` en `default` bloquea otro igual en `emails`). Incluir `queue` en la key para concurrencia por cola.
- Sin `concurrency` declarada → sin restricciones (paralelismo como siempre).
- Clave única debe identificar el recurso: incluir colección/doc/locale en la key (guía; el contrato exige documentación, no aserción).

## Definition of Done

1. `jobs.workflows` registrado y validado (slugs únicos tasks ∪ workflows, `inputSchema` válido, `queue` default `'default'`).
2. Handler de workflow ejecuta tasks registrados (`tasks.<slug>(taskId, { input })`, tipados) e inline (`inlineTask`) en orden `await`, con `req.flexicms`.
3. Reanudación: fallo + reintento re-corre el handler pero los tasks `complete` devuelven output cacheado sin re-ejecutar lógica — verificado por test con efectos secundarios contables.
4. `taskStatus` persistido con la estructura R5 y accesible para pasar outputs entre tasks (ambas vías: retorno y `job.taskStatus`).
5. `retries` de workflow: herencia, `0` anulando tasks, `shouldRestore` en workflows.
6. Concurrency controls: `enableConcurrencyControl`, `concurrency` abreviada y completa (`exclusive`, `supersedes`), exclusión en el runner y borrado de pending con supersedes — todo con tests.
7. Tests en `test/jobs-queue/workflows.spec.ts` + concurrency en `test/jobs-queue/concurrency.spec.ts` (ver `tasks.md`).
8. Fases de `tasks.md` marcadas; `- **Estado:**` de `plan.md` y `tasks.md` coincidente.

## Fuera de alcance

- Best practices de la doc (ids descriptivos, tasks pequeños, pasar IDs): guía, no contrato.
- Encolado del workflow (`flexicms.jobs.queue({ workflow, input })`) → `../jobs/spec.md`.
- El scheduler/runner que recoge y reintenta → `../queues/spec.md`.
- Handler file paths (decidido en `../tasks/spec.md` R8).
