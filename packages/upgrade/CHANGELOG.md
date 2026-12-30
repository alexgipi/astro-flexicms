# @flexicms/upgrade

## 0.1.0-beta.7

No changes in this release.

## 0.1.0-beta.6

### Patch Changes

- 5703889: Introduce `@flexicms/upgrade`, the dedicated upgrade tool for existing FlexiCMS projects (`pnpm dlx @flexicms/upgrade@beta`). It resolves the coordinated release stack from an embedded append-only compatibility manifest (seed `0.1.0-beta.3`–`beta.5`) and selectively bumps a project's `package.json`: every `@flexicms/*` dependency, every `@tiptap/*` dependency, `astro`, `@astrojs/node`, `@astrojs/svelte`, `engines.node` and the `flexicms` script (only when `@flexicms/cli` is installed and the script is missing). Everything else is preserved. It ships with Node preflight (abort before writing), a readable diff with confirmation (`--yes`/`--dry-run`), an allowlisted install command for the detected package manager, atomic writes preserving the original file format, release `notes`/`manualSteps` support and no source/config migrations (database migrations stay on `flexicms migrate`). The publishable matrix grows from 16 to 17 packages (lockstep, dist-tag `beta`); `validate:packages` now fails when the compatibility manifest has no entry for the lockstep version.
