# Tasks

Tasks are individual, reusable functions that can be executed by the FlexiCMS
Jobs Queue. A Task consists of a unique `slug`, an optional `inputSchema` /
`outputSchema` to validate and type its data, and a `handler` function that
performs the work.

### Defining tasks in the config

```ts
import { defineConfig, defineTask } from '@flexicms/core'

const sendWelcomeEmail = defineTask({
  slug: 'sendWelcomeEmail',
  retries: 3,
  inputSchema: [
    { name: 'userEmail', type: 'email', required: true },
    { name: 'userName', type: 'text', required: true },
  ],
  handler: async ({ input, req }) => {
    await req.flexicms.sendEmail({
      to: input.userEmail,
      subject: 'Welcome!',
      text: `Hi ${input.userName}, welcome!`,
    })
    return { output: { emailSent: true } }
  },
})

export default defineConfig({
  // ... other config
  jobs: {
    tasks: [sendWelcomeEmail],
  },
})
```

Task `slug`s must be unique across `jobs.tasks` **and** `jobs.workflows`
(validated by `defineConfig`).

### Type-Safe Task Definitions

Use `defineTask` to derive compile-time types for `input` and `output` from
the schemas — the handler's `input` is typed from `inputSchema`, and the
return value is checked against `outputSchema`:

```ts
const createPost = defineTask({
  slug: 'createPost',
  inputSchema: [{ name: 'title', type: 'text', required: true }],
  outputSchema: [{ name: 'postId', type: 'text', required: true }],
  handler: async ({ input }) => {
    const post = await createPostRecord(input.title)
    return { output: { postId: String(post.id) } } // typed: must include postId
  },
})
```

Without `inputSchema` the handler receives `Record<string, unknown>`; without
`outputSchema` it returns `{ output: unknown }`.

### Scheduling Tasks to Run Automatically

Add a `schedule` array to any task or workflow to queue jobs automatically on
a cron schedule (see [Schedules](schedules.md) for the full lifecycle):

```ts
defineTask({
  slug: 'generateDailyReport',
  schedule: [{ cron: '0 8 * * *', queue: 'reports' }],
  handler: async ({ req }) => {
    /* ... */
  },
})
```

### Common Task Patterns

#### Retries

Set `retries` on the task to automatically retry failed attempts:

```ts
defineTask({
  slug: 'syncToCrm',
  retries: 3,
  handler: async ({ input }) => {
    // if this throws, the job goes back to the queue until totalTried > 3
  },
})
```

Each failed attempt increments `totalTried` on the job and logs the error.
When retries are exhausted, the job is marked `hasError: true`.

#### `onFail` and `onSuccess` hooks

```ts
defineTask({
  slug: 'syncToCrm',
  retries: 2,
  handler: async () => { /* ... */ },
  onSuccess: async ({ input, output, req }) => {
    // runs after a successful attempt
  },
  onFail: async ({ input, job, error, req }) => {
    // runs after each failed attempt, before the retry is scheduled
  },
})
```

#### Non-blocking work with `waitUntil`

Queue a task to run once at a future time:

```ts
await flexicms.jobs.queue({
  task: 'expireTrial',
  input: { userId: '123' },
  waitUntil: new Date('2024-12-25T00:00:00Z'),
})
```

### Handling Task Failures

A task fails by throwing (or rejecting). On failure the runner:

1. Runs the task's `onFail` hook (if any)
2. Decides between retry (`totalTried <= retries` → back to the queue) or
   definitive failure (`hasError: true`)

Cancellations are separate: throwing `JobCancelledError` marks the job as
cancelled — no retries, no `onFail`.

```ts
import { JobCancelledError } from '@flexicms/core'

defineTask({
  slug: 'importPosts',
  handler: async ({ input }) => {
    if (await wasCancelledElsewhere(input.batchId)) {
      throw new JobCancelledError('batch cancelled')
    }
    // ...
  },
})
```

### Understanding Task Execution

The handler receives:

```ts
handler: async ({ input, job, req, tasks, inlineTask }) => {
  // input — validated against inputSchema
  // job   — the live job document (taskStatus, log, ...)
  // req   — request context with req.flexicms
  // tasks / inlineTask — sub-task invokers (see below)
}
```

Handlers are always `await`ed by the runner — a task runs to completion
before the runner moves to the next job.

### Configuring task restoration

`retries` also accepts `{ shouldRestore }` to control whether already
completed steps are re-executed on a retry:

```ts
defineTask({
  slug: 'importPosts',
  retries: {
    shouldRestore: ({ input }) => input.mode !== 'rerun', // or false / true
  },
  handler: async ({ tasks }) => {
    await tasks.validateFile('step-1', { input: { fileId: 'x' } })
  },
})
```

By default (`shouldRestore: true`), steps that already completed return their
cached output on retries without re-running side effects.

### Nested tasks

Task handlers can run registered sub-tasks (or inline functions) with
retries, caching, and resume semantics shared with workflows. Pass the
registry as the second argument of `defineTask` to type the invokers:

```ts
const validateFile = defineTask({
  slug: 'validateFile',
  inputSchema: [{ name: 'fileId', type: 'text', required: true }],
  handler: async ({ input }) => ({ output: { ok: true } }),
})

const importPosts = defineTask(
  {
    slug: 'importPosts',
    handler: async ({ tasks, input }) => {
      // Cached per (slug, taskId): retried jobs don't repeat completed steps
      const { output } = await tasks.validateFile('step-1', {
        input: { fileId: input.fileId },
      })
      // Unregistered one-off logic, cached under `inline`
      await tasks.inlineTask('step-2', {
        task: async () => ({ output: { done: true } }),
      })
    },
  },
  [validateFile],
)
```

Set `jobs.addParentToTaskLog: true` to append a log entry per sub-task with
its `parentTaskSlug` for observability.

> **Difference from Payload:** FlexiCMS does not support Handler File Paths
> (`importHandlerPath`); handlers are inline functions in the config, which
> keeps the config self-contained and typed via `defineTask`/`defineWorkflow`.
