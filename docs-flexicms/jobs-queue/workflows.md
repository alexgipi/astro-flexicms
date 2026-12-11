# Workflows

Workflows are multi-step Jobs. They let you chain multiple Tasks into a
single, resumable unit of work: if step 3 of 5 fails, the retry re-runs the
workflow but steps 1–2 return their cached outputs without repeating side
effects.

### Why use Workflows?

- **Resumability**: completed steps are never re-executed on retries
- **Composability**: reuse registered tasks across workflows
- **Single job semantics**: retries, concurrency keys, schedules, and
  cancellation apply to the whole flow at once

### Defining a workflow

Workflows are defined in `jobs.workflows` with `defineWorkflow`. Pass the
task registry as the second argument to get compile-typed `tasks.<slug>`
invokers:

```ts
import { defineConfig, defineTask, defineWorkflow } from '@flexicms/core'

const validateFile = defineTask({
  slug: 'validateFile',
  inputSchema: [{ name: 'fileId', type: 'text', required: true }],
  handler: async ({ input }) => ({ output: { ok: true } }),
})

const createPosts = defineTask({
  slug: 'createPosts',
  inputSchema: [{ name: 'fileId', type: 'text', required: true }],
  handler: async ({ input }) => ({ output: { created: 10 } }),
})

const importPosts = defineWorkflow(
  {
    slug: 'importPosts',
    retries: 2,
    queue: 'imports',
    handler: async ({ tasks, input }) => {
      await tasks.validateFile('step-1', { input: { fileId: input.fileId } })
      await tasks.createPosts('step-2', { input: { fileId: input.fileId } })
    },
  },
  [validateFile, createPosts],
)

export default defineConfig({
  jobs: {
    tasks: [validateFile, createPosts],
    workflows: [importPosts],
  },
})
```

Each `tasks.<slug>(taskId, { input })` call:

- Caches by `(slug, taskId)` in `job.taskStatus`
- Validates `input` against the task's `inputSchema`
- Persists `input` / `output` / `complete` / `totalTried` immediately (also
  on failure, with `complete: false`)

`inlineTask(taskId, { task })` works the same but with an inline function,
cached under `taskStatus.inline` (untyped by design).

Queue it like any job:

```ts
await flexicms.jobs.queue({
  workflow: 'importPosts',
  input: { fileId: 'file-123' },
})
```

### Understanding Workflow failure & recovery

On a workflow retry, the handler **re-executes from the top**, but every
invoker first checks `job.taskStatus`:

- Steps with `complete: true` return their cached output instantly — no
  side effects repeated
- The failed step re-runs for real
- Unregistered slugs fail the attempt with a descriptive error

This is why descriptive, **stable task IDs** matter (see best practices).

### Accessing Task outputs

Outputs flow between steps in two ways:

```ts
handler: async ({ tasks, job, input }) => {
  const { output } = await tasks.validateFile('step-1', {
    input: { fileId: input.fileId },
  })
  // 1) from the return value
  if (!output.ok) throw new Error('validation failed')
  // 2) from the live job document
  const again = job.taskStatus.validateFile['step-1']?.output
}
```

### Workflow `retries`

- A task's own `retries` always wins
- A task without `retries` inherits the workflow's
- Workflow `retries: 0` cancels the tasks' own retries

### Workflow best practices

These patterns keep workflows debuggable and cheap to retry:

1. **Use descriptive task IDs** — `'validate-file'`, not `'step-2'`. IDs are
   the cache key shown in `job.taskStatus` and logs; stable names make
   resume behavior obvious.
2. **Keep tasks small** — one responsibility per task. Small steps mean
   finer-grained caching on retries and clearer failures in the job log.
3. **Pass IDs, not documents** — input `postId: '123'`, not the whole post.
   Inputs are persisted on the job; small inputs keep the collection lean and
   let the task re-read fresh data when it retries.
4. **Tune retries per type of operation** — idempotent reads can retry
   aggressively; external mutations (emails, payments) should have low or
   zero `retries` and idempotency keys. Prefer `retries: 0` on the workflow
   for flows where partial re-execution is riskier than a manual rerun.
5. **Prefer registered tasks over `inlineTask`** for anything you might want
   to observe, test, or reuse — registered tasks carry schemas, typing and
   per-task logs; inline is fine for glue logic.

### Concurrency Controls

With `jobs.enableConcurrencyControl: true`, workflows (and tasks) can declare
a `concurrency` key so jobs that operate on the same resource don't overlap:

```ts
defineWorkflow({
  slug: 'syncProject',
  // short form: function → key
  concurrency: ({ input }) => `project:${input.projectId}`,
  // or full form: { key, exclusive?, supersedes? }
  // concurrency: {
  //   key: ({ input }) => `project:${input.projectId}`,
  //   exclusive: true,   // default: pending jobs with the same key are excluded while one runs
  //   supersedes: false, // default: set true to delete pending jobs with the same key when a new one is queued
  // },
  handler: async ({ tasks, input }) => {
    /* ... */
  },
})
```

- `exclusive: true` (default) — a running or in-batch key excludes other
  pending jobs with the same key; they run on the next pass
- `supersedes: true` — queueing a new job deletes **pending** jobs with the
  same key (running jobs are never touched); useful for "only the latest
  sync matters"

Schedules also work on workflows: add a `schedule` array exactly like on
tasks (see [Schedules](schedules.md)).
