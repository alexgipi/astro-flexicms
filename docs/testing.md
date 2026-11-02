# Test suites

The canonical FlexiCMS development suite lives in the private `test/` workspace package and runs under Vitest. Package manifests do not own duplicate copies of these migrated tests; root aliases preserve convenient area-specific commands. Stripe, Messages, and Rich Text retain their own package-level test scripts where needed.

## Quick commands

| Command | What it runs |
| --- | --- |
| `pnpm test` or `pnpm test:suite` | Complete central Vitest suite (`unit`, `int`, and `ssr` projects). |
| `pnpm test:suite:unit` | Unit project only. |
| `pnpm test:suite:int` | Integration project, including conditional live suites. |
| `pnpm test:suite:ssr` | SSR/Svelte checks. |
| `pnpm test:fields:option2`, `pnpm test:geo`, `pnpm test:versions` | Focused area aliases into the central suite. |

Run commands from the monorepo root. The central suite's file-level tests can also be selected with Vitest paths from `test/`.

## Interpreting skipped tests

Vitest reports skipped tests as neither passed nor failed: an explicit condition kept them from running. In the latest run, **8 files / 42 tests were skipped** because those cases require live services or a configured consumer server/database. The earlier Phase 4 run showed 7/41; Phase 5 made the Versions PostgreSQL test explicitly skip when `DATABASE_URL` is absent instead of attempting a hard-coded local connection. This is expected for an offline/default run; it is not evidence that the skipped behavior passed. Run the relevant live suite with its documented environment to obtain that evidence.

- `TEST_LIVE` enables suites requiring a running Astro dev server and, for some scenarios, seeded credentials (`TEST_BASE`, `TEST_EMAIL`, `TEST_PASSWORD`).
- `DATABASE_URL` enables PostgreSQL adapter/operator cases, including the versions adapter suite.
- `MONGO_URI` enables the orderable live MongoDB conformance case.
- Some suites combine deterministic assertions with a skipped live `describe`; the deterministic assertions still run.

A skipped case is intentional only when the skip condition matches a real external prerequisite. In particular, the versions adapter suite is skipped unless `DATABASE_URL` is set; it must not silently connect to a hard-coded local database.

## Ownership and structure

- Tests and fixtures live under `test/`, grouped by behavior and Vitest project (`unit`, `int`, `ssr`).
- `packages/core` and `packages/astro` contain product code, not a second legacy test runner.
- `scripts/` is reserved for development/operational tools, not automated test suites.
- Templates do not carry stale monorepo test commands; a consumer's tests belong to its own project.
- Plugin package tests remain separate from `pnpm test`. The standalone `pnpm test:plugin-stripe` currently fails because its legacy runner still imports the removed root `flexicms.config`; migrate or repair that package-owned suite separately before relying on it.

