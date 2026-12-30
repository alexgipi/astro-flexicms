# FlexiCMS Documentation

User documentation for FlexiCMS, the Astro-native headless CMS.

> Sections mirror the structure and concepts of Payload CMS, adapted to
> FlexiCMS naming and runtime: `defineConfig` in `flexicms.config.ts`,
> `getFlexicms()` / `req.flexicms`, internal `flexicms_jobs` collection,
> CLI `flexicms jobs:*` and endpoints under `/api/flexicms-jobs/*`.

## Admin

- [Preview](admin/preview.md) — direct link to the front-end from the Edit View, URL resolution and Draft Preview (co-located / separate app)

## Authentication

- [Password hashing](authentication/password-hashing.md) — bcrypt default, Argon2id/scrypt opt-in, global policy + per-collection override, rehash on login and memory notes
- [Auto-login and auto-refresh](authentication/auto-login-auto-refresh.md) - `admin.autoLogin` (full mode in middleware and `prefillOnly` on `/admin/login`) and `admin.autoRefresh` (silent background token refresh without page reload)
- [Refresh tokens](authentication/refresh-tokens.md) - `auth.refreshTokens`, rotation with reuse detection and 30 s grace window, secure storage, Local API/plugins and `removeTokenFromResponses`

## Live Preview

- [Overview](live-preview/overview.md) — configuration, root→entity merge, toolbar, breakpoints and popup mode
- [Server-side](live-preview/server-side.md) — document events after save/autosave/publish and route refresh
- [Client-side](live-preview/client-side.md) — `@flexicms/live-preview` package, Svelte hook and form-state merge

## AI Assistant

- [Predefined tools](ai/predefined-tools.md) — `contentTools` (Local API), `adminTools` (Admin UI client tools), approvals, default widgets/instructions, `responseInstructions` and `modelOutput` (`full`/`confirmation`)
- [Agent flows](ai/agent-flows.md) — reference-aware describe, `content_validate`, `content_findOrCreate`, changed-content signal and form refresh, locks, explicit batches and guided-flow instructions
- [Product flows](ai/product-flows.md) — app-level ecommerce recipes (`ensureVariantType`, `generateProductVariants`, `setProductCategories`), conversational script and D1 SKU strategy
- [Evals](ai/evals.md) — deterministic/live eval harness for the assistant, scenario authoring, golden product flows and browser QA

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
