# Schedules

Schedules run your tasks and workflows **automatically on a recurring cron**
— no user action, no manual queueing. Each schedule is evaluated by
`handleSchedules`, which enqueues a job when its time is due.

## When to use Schedules

| Feature     | Recurrence    | Use for                                        |
| ----------- | ------------- | ---------------------------------------------- |
| `schedule`  | Recurring     | Nightly reports, weekly cleanups, syncs        |
| `waitUntil` | One-time      | Publish at 3pm tomorrow, trial expiry reminder |

Both ultimately produce the same thing — a job in a queue with a
`waitUntil` timestamp. The difference:

- `waitUntil` is **set manually when you queue a single job** and runs it
  once at that time (see [Jobs](jobs.md#job-options))
- `schedule` is **declared once on a task/workflow** and keeps queuing a new
  job at every cron occurrence, tracked so it never duplicates within a
  window

## Complete Setup Requirements

Schedules need two pieces — both queueing (this page) and running (see
[Queues](queues.md)):

### 1. Schedule Configuration (This Page)

Declare `schedule` on the task or workflow, pointing at a **named queue**:

```ts
defineTask({
  slug: 'generateDailyReport',
  schedule: [{ cron: '0 8 * * *', queue: 'reports' }],
  handler: async ({ req }) => {
    /* generate the report */
  },
})
```

### 2. Runner Configuration (See [Queues](queues.md))

```sh
# Recommended: bin script runs in separate process
# This will both schedule jobs according to the configuration AND run them
flexicms jobs:run --cron "*/5 * * * *" --queue reports --handle-schedules
```

### Quick Checklist

- [ ] `schedule[].cron` uses 5 or 6 fields (`*/5 * * * *` or with seconds)
- [ ] `schedule[].queue` names a real queue
- [ ] A runner watches that same queue (`autoRun[].queue`, `--queue` or
      `allQueues`)
- [ ] Something triggers `handleSchedules` on that queue: the CLI
      `--handle-schedules`, `autoRun` (default behavior), the endpoint
      double-purpose, or `flexicms.jobs.handleSchedules()`

## Handling schedules

### Bin Scripts (Recommended for Dedicated Servers)

```sh
# This will both schedule jobs according to the configuration AND run them
flexicms jobs:run --cron "*/5 * * * *" --queue reports --handle-schedules

# This only handles scheduling - you'll need a separate process to run jobs
flexicms jobs:handle-schedules --cron "*/5 * * * *" --queue reports

# or for all queues:
flexicms jobs:handle-schedules --cron "*/5 * * * *" --all-queues
```

### autoRun (Alternative for Dedicated Servers)

Each `autoRun` tick enqueues the due schedules of its queue **by default**
(before running the batch). Opt out per entry with
`disableScheduling: true`.

### API Endpoint (For Serverless)

```sh
# Enqueue due schedules only
GET /api/flexicms-jobs/handle-schedules?queue=reports

# Or enqueue + run in one call (double purpose of the run endpoint)
GET /api/flexicms-jobs/run?queue=reports
```

`jobs.access.run` is always evaluated — use the `CRON_SECRET` pattern with
your platform cron.

### Local API (For Programmatic Control)

```ts
await flexicms.jobs.handleSchedules({ queue: 'reports' })
await flexicms.jobs.handleSchedules({ allQueues: true })
```

## Defining schedules on Tasks or Workflows

`schedule` is an array — a task can be scheduled multiple times (e.g. twice
daily plus weekly) and works identically on workflows:

```ts
defineWorkflow(
  {
    slug: 'nightlySync',
    schedule: [
      { cron: '0 2 * * *', queue: 'nightly' },
      { cron: '0 18 * * 5', queue: 'nightly' }, // also Fridays at 6pm
    ],
    handler: async ({ tasks }) => {
      /* ... */
    },
  },
  [someTask],
)
```

### Example schedule

```ts
schedule: [
  {
    cron: '*/15 * * * *', // every 15 minutes
    queue: 'default',
    hooks: {
      // Skip if a job of this schedule is still queued or running
      // (this is the default behavior — shown for reference)
      beforeSchedule: async ({ shouldSchedule }) => shouldSchedule,
      afterSchedule: async ({ job }) => {
        console.log(`scheduled ${job.id}`)
      },
    },
  },
]
```

## Scheduling lifecycle

1. **Evaluation** — `handleSchedules` compares each schedule's cron against
   the last time it was scheduled (stored in the internal
   `flexicms_jobs_stats` global, one row per queueable)
2. **Anti-duplicate** — by default, if a job previously enqueued by this
   schedule is still queued (including future `waitUntil`) or running, the
   occurrence is skipped (`duplicate`). Your own `beforeSchedule` hook can
   allow overlapping and/or compute a dynamic `input`
3. **Enqueue** — the job is queued into `schedule.queue` with
   `waitUntil` = next occurrence
4. **Stats update** — `afterSchedule` updates `lastScheduled` (default
   hook); custom hooks can log/metric instead

One occurrence per invocation: if the scheduler was stopped for a while, the
missed occurrences are skipped (no catch-up burst).

## Customizing concurrency and input

`beforeSchedule` can overlap occurrences and inject input computed at
schedule time:

```ts
schedule: [
  {
    cron: '*/15 * * * *',
    queue: 'sync',
    hooks: {
      beforeSchedule: async () => ({
        shouldSchedule: true, // ignore the anti-duplicate default
        input: { since: new Date().toISOString() },
      }),
    },
  },
]
```

## Scheduling in serverless environments

On serverless there is no persistent timer, so `autoRun` won't run — but the
endpoint approach works the same:

1. Set `jobs.access.run` to check a shared secret (`CRON_SECRET`)
2. Point your platform cron at `GET /api/flexicms-jobs/run?queue=<queue>`
   (double purpose: enqueues due schedules, then runs a batch)

## Common Schedule Patterns

| Pattern                    | Cron              | Notes                        |
| -------------------------- | ----------------- | ---------------------------- |
| Every 5 minutes             | `*/5 * * * *`     | High-frequency syncs         |
| Hourly                     | `0 * * * *`      |                               |
| Daily at 8 AM              | `0 8 * * *`      | Reports, digests             |
| Weekdays at 6pm            | `0 18 * * 1-5`   | End-of-day processing        |
| Weekly (Sunday midnight)   | `0 0 * * 0`      | Cleanups                     |
| Monthly (1st, midnight)    | `0 0 1 * *`      | Invoicing, archives          |

### Real-World Examples

```ts
// Nightly search reindex
defineTask({
  slug: 'reindexSearch',
  schedule: [{ cron: '0 3 * * *', queue: 'maintenance' }],
  handler: async ({ req }) => { /* ... */ },
})

// Friday evening newsletter
defineWorkflow({
  slug: 'sendNewsletter',
  schedule: [{ cron: '0 18 * * 5', queue: 'emails' }],
  handler: async ({ tasks }) => { /* ... */ },
})
```

## Troubleshooting Schedules

### Scheduled Jobs queued but not running

The scheduling side works but no runner watches the schedule's queue — see
[Queues troubleshooting](queues.md#troubleshooting). Verify
`schedule[].queue` matches the runner's queue.

### Jobs running at wrong times

You ran jobs manually while the schedule was due. The scheduler enqueues with
`waitUntil` = next occurrence, so jobs run no earlier than their slot; check
the job's `waitUntil` and your runner's cron cadence (a `*/5` runner adds up
to 5 minutes of lag by design).

### Multiple instances of the same scheduled job

Two things enqueue schedules concurrently (e.g. `autoRun` **and** a CLI
`--handle-schedules` worker on the same queue). Keep a single scheduler per
queue — the anti-duplicate check is advisory at queue time, not an atomic
lock.

### Custom beforeSchedule hook

If you return `{ shouldSchedule: false }` the occurrence is skipped with
reason `hook`; return `{ shouldSchedule: true }` (with or without `input`)
to force it through.

### One-time future jobs

For a single future job, don't use `schedule` — queue it with `waitUntil`
instead ([Jobs](jobs.md#job-options)). Content publishing has this built in:
enable `versions.drafts.schedulePublish` on a collection to schedule
publish/unpublish dates from the Admin.
