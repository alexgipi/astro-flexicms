# Queues

Queues deal with how to _run your jobs_. Up to this point, all we've covered
is how to queue up jobs to run, but so far, we aren't actually running any
jobs.

A **Queue** is a grouping of jobs that should be executed in order of when
they were added.

When you go to run jobs, FlexiCMS will query for any jobs that are added to
the queue and then run them. By default, all queued jobs are added to the
`default` queue.

**But, imagine if you wanted to have some jobs that run nightly, and other
jobs which should run every five minutes.**

By specifying the `queue` name when you queue a new job using
`flexicms.jobs.queue()`, you can queue certain jobs with
`queue: 'nightly'`, and other jobs can be left in the default queue.

## Executing jobs

### Multiple workers on the same queue

FlexiCMS v1 assumes **a single runner per queue**. Atomic multi-worker job
claiming is not implemented yet — running two concurrent workers against the
same queue can pick up the same jobs twice. Use one worker per queue (or
`--all-queues` on a single process) and revisit this page when multi-runner
support lands.

### Bin script (Recommended for Dedicated Servers)

```sh
# Basic usage - run jobs from default queue
flexicms jobs:run

# Run with custom queue and limit
flexicms jobs:run --queue myQueue --limit 15

# Run on a cron schedule (recommended for production)
flexicms jobs:run --cron "*/5 * * * *" --queue myQueue

# Run and also handle schedules (both queuing and running)
flexicms jobs:run --cron "*/5 * * * *" --queue myQueue --handle-schedules

# Run all jobs from all queues
flexicms jobs:run --all-queues
```

The CLI is a process separate from your Astro server. On a dedicated server
(or docker-compose) this is the most robust setup: the worker survives
serverless deployments, HMR and rebuilds, and a transient tick error
(database briefly down) is reported and the loop continues with the next
occurrence instead of crashing.

```yaml
# docker-compose.yml or similar
services:
  app:
    build: .
  jobs-worker:
    build: .
    command: flexicms jobs:run --cron "*/5 * * * *" --all-queues --handle-schedules
```

The CLI loads your `flexicms.config.ts` and runs without evaluating
`jobs.access` (it's your own server process).

### autoRun (Alternative for Dedicated Servers)

`autoRun` starts in-process timers when FlexiCMS is integrated with a
**persistent Astro server** — `astro dev`, `astro preview` or a Node server
entrypoint — so queued jobs are processed automatically without a separate
worker process:

```ts
export default defineConfig({
  jobs: {
    tasks: [/* ... */],
    autoRun: [
      { cron: '* * * * *', queue: 'critical', limit: 100 },
      { cron: '*/5 * * * *', queue: 'default', limit: 50 },
    ],
    // optional: evaluated before every tick; false skips the tick
    shouldAutoRun: (flexicms) => !isMaintenanceWindow(),
  },
})
```

Each tick: `shouldAutoRun` → enqueue due schedules of the queue (unless
`disableScheduling: true`) → run one batch (`limit`, default 10).

`autoRun` also accepts a function for dynamic entries:

```ts
autoRun: (flexicms) => [
  { cron: '* * * * *', queue: process.env.JOBS_QUEUE ?? 'default' },
]
```

For a standalone Node server (custom entrypoint), start the timers
explicitly:

```ts
import { startAutoRun } from '@flexicms/astro'
```

On serverless builds the timers detect the environment and disable
themselves with a warning — use the [endpoint](#endpoint) instead.

### Endpoint

Every FlexiCMS project exposes a REST endpoint that runs one batch of jobs:

```sh
GET /api/flexicms-jobs/run?limit=10&queue=default        # also enqueues due schedules
GET /api/flexicms-jobs/run?disableScheduling=true        # only run, skip schedules
GET /api/flexicms-jobs/run?allQueues=true&limit=25
```

Unlike the Local API, `jobs.access.run` is **always** evaluated here —
perfect for platform crons with a shared secret (the `CRON_SECRET` pattern):

```ts
export default defineConfig({
  jobs: {
    access: {
      run: ({ req }) => req.headers?.authorization === `Bearer ${process.env.CRON_SECRET}`,
    },
  },
})
```

Then point your platform cron (Vercel Cron, GitHub Actions, classic crontab)
at the URL with the `Authorization` header.

A companion endpoint enqueues due schedules without running jobs:

```sh
GET /api/flexicms-jobs/handle-schedules?queue=nightly
GET /api/flexicms-jobs/handle-schedules?allQueues=true
```

### Local API (For Programmatic Control)

```ts
const flexicms = getFlexicms()

// Run one batch of the default queue
const { results } = await flexicms.jobs.run({})

// Custom queue + batch size
await flexicms.jobs.run({ queue: 'nightly', limit: 25 })

// All queues
await flexicms.jobs.run({ allQueues: true })

// One specific job, regardless of queue / waitUntil
await flexicms.jobs.runByID({ id: jobId })
```

`results` reports per-job `status` (`succeeded` / `failed` / `cancelled` /
`skipped`) plus the `error` message for failures. With
`overrideAccess: false`, `jobs.access.run` is evaluated.

## Processing Order

By default, jobs are processed first in, first out (FIFO). This means that
the first job added to the queue will be the first one processed. However,
you can also configure the order in which jobs are processed.

### Jobs Configuration

You can configure the order in which jobs are processed in the jobs
configuration by passing the `processingOrder` property. This mimics the
`flexicms.find` sort syntax.

```ts
export default defineConfig({
  // Other configurations...
  jobs: {
    tasks: [
      // your tasks here
    ],
    processingOrder: '-createdAt', // Process jobs in reverse order of creation = LIFO
  },
})
```

You can also set this on a queue-by-queue basis:

```ts
export default defineConfig({
  // Other configurations...
  jobs: {
    processingOrder: {
      default: 'createdAt', // FIFO
      queues: {
        nightly: '-createdAt', // LIFO
        myQueue: '-createdAt', // LIFO
      },
    },
  },
})
```

If you need even more control over the processing order, you can pass a
function that returns the processing order — this function will be called
every time a queue starts processing jobs.

```ts
export default defineConfig({
  // Other configurations...
  jobs: {
    processingOrder: ({ queue }) => {
      if (queue === 'myQueue') {
        return '-createdAt' // LIFO
      }
      return 'createdAt' // FIFO
    },
  },
})
```

### Local API

You can override the order for a single invocation by passing
`processingOrder` to `flexicms.jobs.run`. It wins over the config (global,
per-queue or function) for that batch only and is never persisted per job:

```ts
await flexicms.jobs.run({
  queue: 'nightly',
  processingOrder: '-createdAt', // this batch runs LIFO
})
```

## Common Queue Strategies

### Priority-Based Queues

Separate jobs by priority to ensure critical tasks run quickly:

```ts
export default defineConfig({
  jobs: {
    tasks: [/* ... */],
    autoRun: [
      { cron: '* * * * *', queue: 'critical', limit: 100 },
      { cron: '*/5 * * * *', queue: 'default', limit: 50 },
    ],
  },
})
```

### Environment-Based Execution

Use a queue per environment stage so jobs only run where their dependencies
exist:

```ts
await req.flexicms.jobs.queue({
  task: 'syncStripeData',
  input: { id: 'cus_123' },
  queue: process.env.STAGE === 'production' ? 'prod-sync' : 'staging-sync',
})
```

### Feature-Based Queues

Group heavy/low-priority features (search reindexing, thumbnails, exports)
into their own queue so they never delay transactional work like emails.

## Choosing an Execution Method

| Method        | Platform              | Best for                                    |
| ------------- | ---------------------- | ------------------------------------------- |
| Bin script    | Dedicated / containers | Production workers with fine cron control   |
| `autoRun`     | Persistent Node server | Single-server apps, no extra infrastructure |
| Endpoint      | Serverless             | Platform crons with `CRON_SECRET`           |
| Local API     | Any                    | Tests, one-off admin actions                |

## Troubleshooting

### Jobs aren't running (Most Common Issues)

**1. No runner is active.** Queuing a job only writes a document. Something
must call `flexicms.jobs.run()`: check that `autoRun` is configured, that
your CLI worker process is up, or that your platform cron hits
`/api/flexicms-jobs/run`.

**2. Queue name mismatch.** A job queued into `'reports'` is never executed
by a runner watching `'default'`. Verify the exact queue name on both sides
— including `schedule[].queue` vs `autoRun[].queue` / `--queue`, which must
match too.

**3. `waitUntil` is in the future.** Jobs with a future `waitUntil` are
deliberately excluded from pickup. Inspect the job's `waitUntil` before
assuming it's stuck.

**4. Serverless without `autoRun`.** On serverless builds the timers disable
themselves with a warning. Switch to the endpoint + platform cron
(`CRON_SECRET` pattern) or a dedicated CLI worker.

**5. Worker crashed with `processing: true`.** If a runner dies mid-job,
the job stays marked `processing: true` and is never picked up again.
Recover it by cancelling (`flexicms.jobs.cancelByID`) and queueing again,
or clear the flag via the Admin if you exposed the collection with
`jobsCollectionOverrides`.

**6. Two runners on the same queue.** v1 is single-runner per queue; a
second concurrent worker can double-execute jobs. Split queues between
workers instead.

### Jobs running but failing

Check the job's `error` and `log` (via the exposed collection or Local API).
Failed attempts retry up to `retries`; once exhausted, `hasError: true`
marks the job as definitively failed — fix the cause and queue a new job.

### Jobs running too slowly

- Increase `limit` per batch on the runner (`autoRun[].limit`, `--limit`, or
  endpoint `?limit=`)
- Tighten the cron (`* * * * *` instead of `*/5 * * * *`)
- Move heavy features into a dedicated queue with their own worker
- Raise `processingOrder` awareness: LIFO (`-createdAt`) starves old jobs —
  only use it where the newest job matters most
