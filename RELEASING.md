# Releasing FlexiCMS packages

Distribution contract: `specs/distribution/npm-packages/spec.md`. This document describes the release procedure for the 16 publishable packages (`packages/*`).

## Publishable packages (allowlist)

`@flexicms/ai`, `@flexicms/ai-ui`, `@flexicms/astro`, `@flexicms/cli`, `@flexicms/core`, `@flexicms/db`, `@flexicms/email-nodemailer`, `@flexicms/email-resend`, `@flexicms/json-tree-viewer`, `@flexicms/live-preview`, `@flexicms/plugin-ai`, `@flexicms/plugin-stripe`, `@flexicms/richtext`, `@flexicms/storage-s3`, `@flexicms/translations` and `create-flexicms-app`.

`templates/basic`, `templates/blank`, `test` and the repository root are `private: true` and are never published. `scripts/publish-beta.mjs` only publishes this allowlist and uses `pnpm publish <tarball>` (never `pnpm -r publish` or `npm publish`).

## Prerequisites

1. The npm account/organisation owns the `@flexicms` scope. Verify with `npm login`/`npm whoami` and check access to the scope before the first publication.
2. Automation token or 2FA-capable session configured for npm (`NPM_TOKEN` in CI, or local `npm login`/`.npmrc`). The scoped packages declare `publishConfig.access: "public"`.
3. A local PostgreSQL instance for the Q4 consumer smoke (`SMOKE_DATABASE_ADMIN_URL`, default `postgres://postgres:Play69!!@127.0.0.1:5432/postgres`).
4. The repository must be public: `create-flexicms-app` downloads the template tarball from `codeload.github.com` at the release tag (`v<version>`). `publish:beta` creates and pushes that tag automatically; the Q4 smoke runs after the tag exists.

## Versioning (lockstep beta)

All 16 packages share one exact version via the Changesets `fixed` group (`.changeset/config.json`). The initial public line is `0.1.0-beta.x`; pre-release mode is enabled with tag `beta` (`.changeset/pre.json`).

```sh
pnpm changeset                 # describe the change(s)
pnpm changeset version         # bumps all 16 packages in lockstep, keeps beta prereleases
pnpm install                   # refresh pnpm-lock.yaml if needed
```

Changesets only versions packages referenced by changesets in the fixed group; verify all 16 manifests share the same version before releasing (`pnpm validate:packages` checks this).

## Release tag

Templates are not bundled in `create-flexicms-app`: the CLI downloads `templates/<name>` from GitHub at the tag matching its own version (`v<version>`), and resolves the FlexiCMS packages to that same version by default.

`publish:beta` handles the tag automatically: after the cheap gates pass and before the Q4 smoke (which downloads the template from that tag), it verifies `v<version>` on `origin`. If missing, it creates and pushes the tag at `HEAD`; if it already points to a different commit, the release aborts (bump the version or delete/move the tag). `--dry-run` never pushes tags. In CI the workflow grants `contents: write` so `git push` can create the tag; locally your git credentials are used.

## Gates

Run before any publication:

```sh
pnpm build:packages            # dist (ESM + .d.ts) of the 16 packages
pnpm test:packages             # package test suites
pnpm audit:imports             # Q2: every bare import declared
pnpm validate:packages         # Q1: tarballs, manifests, exports, publint, attw
pnpm smoke:packages            # Q3: Node imports + NodeNext/Bundler typecheck from tarballs
pnpm smoke:app                 # Q4: create-flexicms-app -> strict pnpm install -> build/dev/CLI
pnpm typecheck
pnpm --dir templates/basic typecheck
pnpm --dir templates/basic build
```

`pnpm publish:beta` runs the gates (build, validate, Q3, Q4 and package tests) automatically before publishing; use `--skip-smoke-app` only when Q4 was already verified in the same environment.

## Publishing

Local authenticated release:

```sh
pnpm publish:beta              # publishes all 16 at the lockstep version with --tag beta
pnpm publish:beta -- --dry-run
```

CI release: run the **Publish beta** workflow (`workflow_dispatch`) with the `NPM_TOKEN` repository secret configured; it runs `pnpm publish:beta -- --tag beta` with the same gates and PostgreSQL service.

The wrapper:

- refuses packages outside the allowlist/count, private packages, non-lockstep versions, non-`-beta.` versions for the `beta` tag and a remote `v<version>` tag pointing to another commit; creates and pushes the tag at `HEAD` when missing;
- builds each package (`prepack`), runs `pnpm pack` to apply `publishConfig`/rewrite `workspace:*` to the published version, and removes monorepo-only `scripts`/`devDependencies` from the published manifest;
- skips versions already present in the registry (idempotent re-runs);
- publishes with `pnpm publish <tarball> --tag beta --no-git-checks --ignore-scripts` (plus `--access public` for scoped packages);
- checks `version` and dist-tag `beta` in the registry for every published package and reports published/skipped/failed.

Order is dependency-safe for the workspace (translations/adapters/UI first, then core/db, then astro/cli/create-flexicms-app); `@flexicms/core` ↔ `@flexicms/db` are published in the same run after both are built and validated.

## Verification after publish

```sh
npm view @flexicms/core@beta version
npm view @flexicms/core dist-tags
npm view create-flexicms-app dist-tags
npx create-flexicms-app@beta my-app --template basic --db postgres --db-connection-string <url> --use-pnpm
cd my-app && pnpm install && pnpm build && pnpm flexicms generate:types
```

Check that `beta` points to the published version for all 16 packages and that `latest` does not point to a prerelease. Also confirm the scaffolded app was downloaded from the `v<version>` tag (use `--debug` if needed) and that its `package.json` contains the exact published FlexiCMS version. Do not promote to `latest` as part of the beta spec; promotion is a later explicit action (`npm dist-tag add <pkg>@<version> latest`, documented for the future).

## Rollback / dist-tags

- If a package was published partially, re-run `pnpm publish:beta`: existing versions are skipped and missing ones are published; fix forward with a new `beta.x` version if a bad build was published (npm does not allow overwriting a version).
- To move a dist-tag away from a bad version (only after deciding the target), use `npm dist-tag add <pkg>@<version> beta` / `npm dist-tag rm <pkg> beta` (or `latest` for promotion). Never publish the next beta with `--tag latest`.
- If a tarball was not published, `beta` is not verified for it and the wrapper exits non-zero; check the release summary.

## Packaging decisions

- `@flexicms/core/scripts/generate-import-map` resolves to `dist/scripts/generate-import-map.js` (bundled for the consumer import-map plugin).
- `@flexicms/core/website/catalog` was a stale export without a source file and was removed.
- `@flexicms/astro/pages/*` maps to `dist/pages/*` (`.astro`/`.js` sources processed by Astro/Vite); the explicit `./pages/api/flexicms-jobs/run` subpath points to its compiled route in `dist`.
- Svelte/Astro component sources are shipped for Vite/Astro to compile; runes modules compile to `.svelte.js`, and `.svelte.d.ts`/`.astro.d.ts` stubs make type resolution valid under `NodeNext`/`Bundler`.
- `@flexicms/cli` and `@flexicms/db` include `tsx` as a runtime dependency to load the consumer's TypeScript `flexicms.config.ts` and its TS imports.
- The `@flexicms/astro` integration adds workspace/Vite-processed packages (`@flexicms/astro`, `@flexicms/translations`, `@flexicms/richtext`, `@flexicms/ai-ui`, `@flexicms/live-preview`, `@flexicms/json-tree-viewer`, `@ai-sdk/svelte`, `svelte-sonner`) to `ssr.noExternal`; templates no longer need a `noExternal` workaround.
