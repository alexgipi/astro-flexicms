# Jobs

A **Job** is a single instance of work to be performed. Tasks and Workflows
define _how_ work is performed — a Job is the actual unit that gets queued,
executed, retried, and logged.

Jobs are stored in the FlexiCMS database in the internal `flexicms_jobs`
collection, and you can decide to keep a running list of all jobs, or
configure FlexiCMS to delete the job when it has been successfully executed
(`jobs.deleteJobOnComplete`).

#### Queuing a new job

In order to queue a job, you can use the `flexicms.jobs.queue` function.

Here's how you'd queue a Job, which will run a `createPostAndUpdate` workflow:

```ts
const flexicms = getFlexicms() // or use req.flexicms inside hooks/endpoints

const createdJob = await flexicms.jobs.queue({
  // Pass the name of the workflow
  workflow: 'createPostAndUpdate',
  // The input type will be automatically typed
  // according to the input you've defined for this workflow
  input: {
    title: 'my title',
  },
})
```

And to queue a standalone Task, you'd only need to pass the `task` slug
instead (pass exactly one of `task`/`workflow`):

```ts
const createdJob = await flexicms.jobs.queue({
  task: 'sendWelcomeEmail',
  input: {
    userEmail: 'user@example.com',
    userName: 'User',
  },
})
```

The input is validated against the `inputSchema` of the task/workflow at
queue time — invalid input throws and no job is created.

### Where to Queue Jobs

Jobs can be queued from anywhere in your application. The most common scenarios are:

- **Collection / Global hooks** — e.g. `afterChange` of a `users` collection
  queues a welcome email job (`req.flexicms` is available in all hook args)
- **Custom REST endpoints** (`endpoints` in your config)
- **Astro server code** — `getFlexicms()` in `.astro` pages, actions or API
  routes
- **Manually** — e.g. from the CLI or your own admin tooling

### Job Options

#### `waitUntil`

Pass a `Date` to schedule the job to run at a specific date/time in the
future. The job will not be picked up by any runner until that time passes.

```ts
await flexicms.jobs.queue({
  task: 'publishPost',
  input: { postId: '123' },
  waitUntil: new Date('2024-12-25T15:00:00Z'),
})
```

This is a **one-time** future execution — unlike the `schedule` property of
tasks/workflows, which queues a new job automatically on a recurring cron
(see [Schedules](schedules.md)).

#### `queue`

Assign the job to a specific queue (defaults to `'default'`). Runners only
execute jobs from the queues they are configured to watch — the queue name
must match between queueing and running.

#### `log`

Add custom log entries for debugging or tracking, persisted from job
creation:

```ts
await flexicms.jobs.queue({
  task: 'syncPost',
  input: { postId: '123' },
  log: [{ message: 'queued from admin action', state: 'info' }],
})
```

#### `req`

Pass the request context for access control. When `overrideAccess: false`
(default is `true`), `jobs.access.queue` is evaluated with this `req`.

#### `overrideAccess`

Skip Jobs access control when set to `true` (the default). With `false`,
`jobs.access.queue` decides whether the caller may queue jobs.

### Cancelling jobs

Jobs that are queued or currently running can be cancelled:

```ts
// Cancel one job by ID
await flexicms.jobs.cancelByID({ id: createdJob.id })

// Cancel in batch with a `where` query (same syntax as flexicms.find)
await flexicms.jobs.cancel({
  where: { taskSlug: { equals: 'syncPost' } },
})
```

A cancelled job gets `cancelledAt` set, is excluded from future pickup, and a
running job stops between its tasks with `status: 'cancelled'`. A task can
also cancel itself by throwing `JobCancelledError` — no retries or `onFail`
hooks run for cancellations. With `overrideAccess: false`,
`jobs.access.cancel` is evaluated.

### Job access control

```ts
export default defineConfig({
  jobs: {
    access: {
      queue: ({ req }) => Boolean(req.user),
      run: ({ req }) => Boolean(req.user),
      cancel: ({ req }) => Boolean(req.user),
    },
    // ...
  },
})
```

By default, queueing/cancelling skip access (`overrideAccess` defaults to
`true`, Local API parity) while the REST run endpoint _always_ evaluates
`jobs.access.run` — see the `CRON_SECRET` pattern in
[Queues](queues.md#endpoint).

### Inspecting jobs

The `flexicms_jobs` collection is internal by default. To watch job state in
the Admin (read-only), pass `jobsCollectionOverrides`:

```ts
export default defineConfig({
  jobs: {
    jobsCollectionOverrides: ({ defaultJobsCollection }) => ({
      ...defaultJobsCollection,
    }),
    // ...
  },
})
```

The default shape is authenticated read + denied generic writes; job
operations always go through `flexicms.jobs.*`.
