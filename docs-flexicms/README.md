# FlexiCMS Documentation

User documentation for FlexiCMS, the Astro-native headless CMS.

> Sections mirror the structure and concepts of Payload CMS, adapted to
> FlexiCMS naming and runtime: `defineConfig` in `flexicms.config.ts`,
> `getFlexicms()` / `req.flexicms`, internal `flexicms_jobs` collection,
> CLI `flexicms jobs:*` and endpoints under `/api/flexicms-jobs/*`.

## Admin

- [Preview](admin/preview.md) — direct link to the front-end from the Edit View, URL resolution and Draft Preview (co-located / separate app)

## Live Preview

- [Overview](live-preview/overview.md) — configuration, root→entity merge, toolbar, breakpoints and popup mode
- [Server-side](live-preview/server-side.md) — document events after save/autosave/publish and route refresh
- [Client-side](live-preview/client-side.md) — `@flexicms/live-preview` package, Svelte hook and form-state merge

## AI Assistant

- [Predefined tools](ai/predefined-tools.md) — `contentTools` (Local API), `adminTools` (Admin UI client tools), approvals, default widgets/instructions, `responseInstructions` and `modelOutput` (`full`/`confirmation`)

## TypeScript

- [Generating Types](typescript/generating-types.md) — `flexicms generate:types`, config, plugins, `$ref`s and typed Local API

## Jobs Queue

- [Overview](jobs-queue/overview.md) — what the Jobs Queue is and how jobs flow through the system
- [Quick Start Example](jobs-queue/quick-start-example.md) — from zero to a running job in ~5 minutes
- [Jobs](jobs-queue/jobs.md) — job instances and `flexicms.jobs.queue()`
- [Tasks](jobs-queue/tasks.md) — `defineTask`, retries, sub-tasks
- [Workflows](jobs-queue/workflows.md) — `defineWorkflow`, recovery, concurrency, best practices
- [Queues](jobs-queue/queues.md) — running jobs (CLI, `autoRun`, endpoint, Local API) and troubleshooting
- [Schedules](jobs-queue/schedules.md) — recurring cron schedules, `schedule` vs `waitUntil`
