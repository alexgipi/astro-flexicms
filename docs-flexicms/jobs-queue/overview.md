# Overview

FlexiCMS' Jobs Queue is a background job system that lets you run work
_asynchronously_ from your application's request cycle. Instead of performing
slow or failure-prone operations inline (sending emails, syncing third-party
systems, generating reports), you define **Tasks** and **Workflows**, enqueue
**Jobs** that reference them, and a **Queue runner** executes them on a
schedule you control.

Jobs are stored as documents in the internal `flexicms_jobs` collection, so
every job is persisted, observable, and retryable — even if your server
restarts mid-flight.

### Example use cases

- Send a welcome email when a user signs up — without blocking the signup response
- Sync content to a third-party system (search index, CRM, analytics) after publish
- Generate nightly reports and cleanups
- Schedule a post to publish at a future date (`waitUntil`)
- Fan out long-running imports across multiple small, retryable steps (Workflows)

### How it works

1. **Define** tasks (single units of work) and optionally workflows (multi-step
   compositions) in `jobs` inside your `flexicms.config.ts`.
2. **Queue** a job with `flexicms.jobs.queue({ task | workflow, input })` from
   any server-side code — hooks, custom endpoints, middleware, or
   `getFlexicms()` in Astro server code.
3. **Run** jobs with one of the four triggers: the CLI
   (`flexicms jobs:run`), `autoRun` timers built into the Astro integration,
   the REST endpoint (`GET /api/flexicms-jobs/run`), or the Local API
   (`flexicms.jobs.run()`).
4. **Observe**: every attempt, error, and output is persisted on the job
   document (`log`, `taskStatus`, `totalTried`, `hasError`, `completedAt`,
   `cancelledAt`).

### How Jobs Flow Through the System

```
                    ┌────────────────────────────────────────────┐
                    │  flexicms.config.ts (jobs config)          │
                    │  tasks[]  workflows[]  schedules[]         │
                    └────────────────────────────────────────────┘
                                        │
              queue()                   │            handleSchedules()
   (hooks, endpoints, code) ──────────►│││──────────► (cron schedules due)
                                        ▼▼▼
                              ┌───────────────────┐
                              │  flexicms_jobs    │  (internal collection)
                              │  queue: 'default' │
                              └───────────────────┘
                                        │
             ┌──────────────┬──────────┴─────────┬───────────────┐
             ▼              ▼                    ▼               ▼
       CLI worker      autoRun timer      REST endpoint    Local API
   flexicms jobs:run   (Astro server)  /api/flexicms-jobs  flexicms.jobs.run()
             │              │              │    /run             │
             └──────────────┴──────────────┴─────────────────────┘
                                        │
                                        ▼
                              execute task / workflow
                    (retries, cancellation, concurrency keys)
```

### Common Pitfalls

- **Nothing runs your jobs.** Queuing a job stores it; something must call a
  runner. Set up `autoRun`, a CLI worker, or hit the endpoint on a cron.
  See [Troubleshooting](queues.md#troubleshooting).
- **Queue name mismatch.** A job queued into `'reports'` is only executed by
  a runner watching `'reports'` (or `allQueues`/`--all-queues`).
- **Serverless platforms have no persistent timers.** `autoRun` disables
  itself on serverless builds with a warning — use the REST endpoint behind
  a platform cron instead.
- **One runner per queue.** FlexiCMS v1 assumes a single runner per queue;
  running two concurrent workers on the same queue can double-execute jobs.

### Inspecting Jobs

By default the `flexicms_jobs` collection is internal (invisible to REST and
the Admin). Pass `jobs.jobsCollectionOverrides` in your config to expose it
read-only for inspection — the default shape allows authenticated reads and
denies generic writes; job operations always go through `flexicms.jobs.*`.
