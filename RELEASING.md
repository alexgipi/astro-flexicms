# Releasing FlexiCMS packages

Distribution contract: `specs/distribution/npm-packages/spec.md`. This document describes the release procedure for the 17 publishable packages (`packages/*`).

## Publishable packages (allowlist)

`@flexicms/ai`, `@flexicms/ai-ui`, `@flexicms/astro`, `@flexicms/cli`, `@flexicms/core`, `@flexicms/db`, `@flexicms/email-nodemailer`, `@flexicms/email-resend`, `@flexicms/json-tree-viewer`, `@flexicms/live-preview`, `@flexicms/plugin-ai`, `@flexicms/plugin-stripe`, `@flexicms/richtext`, `@flexicms/storage-s3`, `@flexicms/translations`, `@flexicms/upgrade` and `create-flexicms-app`.

`templates/basic`, `templates/blank`, `test` and the repository root are `private: true` and are never published. `scripts/publish-beta.mjs` only publishes this allowlist and uses `pnpm publish <tarball>` (never `pnpm -r publish` or `npm publish`).

## Prerequisites

1. The npm account/organisation owns the `@flexicms` scope. Verify with `npm login`/`npm whoami` and check access to the scope before the first publication.
2. Automation token or 2FA-capable session configured for npm (`NPM_TOKEN` in CI, or local `npm login`/`.npmrc`). The scoped packages declare `publishConfig.access: "public"`.
3. A local PostgreSQL instance for the Q4 consumer smoke (`SMOKE_DATABASE_ADMIN_URL`, default `postgres://postgres:Play69!!@127.0.0.1:5432/postgres`).
4. The repository must be public: `create-flexicms-app` downloads the template tarball from `codeload.github.com` at the release tag (`v<version>`). `publish:beta` creates and pushes that tag automatically; the Q4 smoke runs after the tag exists.

## Versioning (lockstep beta)

All 17 packages share one exact version via the Changesets `fixed` group (`.changeset/config.json`). The initial public line is `0.1.0-beta.x`; pre-release mode is enabled with tag `beta` (`.changeset/pre.json`).

Automated flow: run `pnpm changeset` for your changes and push/merge to `master`; the Release workflow opens the Version Packages PR, and merging it runs the version command and publishes.

Manual equivalent:

```sh
pnpm changeset                 # describe the change(s)
pnpm changeset version         # bumps all 17 packages in lockstep, keeps beta prereleases
pnpm install                   # refresh pnpm-lock.yaml if needed
```

Changesets only versions packages referenced by changesets in the fixed group; verify all 17 manifests share the same version before releasing (`pnpm validate:packages` checks this).

### Compatibility manifest entry (upgrade gate)

Every release must add its entry to `packages/upgrade/src/compatibility.json` (version → `node`/`astro`/`@astrojs/node`/`@astrojs/svelte`/`tiptap` stack) **in the same versioning commit** — the manifest is append-only and embedded in `@flexicms/upgrade`, which cannot resolve a target version without it (specs/distribution/upgrade I3/M2).

The entry is generated automatically: `pnpm version-packages` runs `changeset version && node scripts/sync-compatibility-manifest.mjs`, so the **Version Packages** PR created by the Release workflow already carries the `0.1.0-beta.x` entry. The script derives the stack from the root `package.json` (`engines.node`, exact `astro`/`@astrojs/node`/`@astrojs/svelte` pins and the common `@tiptap/*` pin) and appends it to the manifest; it is idempotent (no-op when the version already has an entry) and preserves the committed tab formatting. It runs for both the automated workflow and the manual `pnpm changeset version` flow.

`notes`/`manualSteps` for a version are not derived: add them by hand to the bot PR if needed. Fallback if the script could not run (e.g. a Version Packages PR opened before the automation landed): add the entry by hand to that branch before merging. `pnpm validate:packages` (and therefore CI and `publish:beta`) still fails when the lockstep version has no manifest entry, as a safety net.

## Release tag

Templates are not bundled in `create-flexicms-app`: the CLI downloads `templates/<name>` from GitHub at the tag matching its own version (`v<version>`), and resolves the FlexiCMS packages to that same version by default.

`publish:beta` handles the tag automatically: after the cheap gates pass and before the Q4 smoke (which downloads the template from that tag), it verifies `v<version>` on `origin`. If missing, it creates and pushes the tag at `HEAD`; if it already points to a different commit, the release aborts (bump the version or delete/move the tag). `--dry-run` never pushes tags. In CI the workflow grants `contents: write` so `git push` can create the tag; locally your git credentials are used.

## Gates

Run before any publication:

```sh
pnpm build:packages            # dist (ESM + .d.ts) of the 17 packages
pnpm test:packages             # package test suites
pnpm audit:imports             # Q2: every bare import declared
pnpm validate:packages         # Q1: tarballs, manifests, exports, publint, attw + upgrade manifest entry
pnpm smoke:packages            # Q3: Node imports + NodeNext/Bundler typecheck from tarballs
pnpm smoke:app                 # Q4: create-flexicms-app -> strict pnpm install -> build/dev/CLI
pnpm typecheck
pnpm --dir templates/basic typecheck
pnpm --dir templates/basic build
```

`pnpm publish:beta` runs the gates (build, validate, Q3, Q4 and package tests) automatically before publishing; use `--skip-smoke-app` only when Q4 was already verified in the same environment. The Q4 smoke downloads the template from the release tag, which the publisher creates just before running it; CI sets `SMOKE_TEMPLATE_REF` to the pushed commit SHA so it can validate branches before any release tag exists.

## Publishing

### Automated release (normal flow)

The **Release** workflow (`.github/workflows/release.yml`) runs on every push to `master` and on manual dispatch:

1. If `.changeset/*.md` files exist, it runs `changesets/action/version`, which opens or updates the **Version Packages** PR with `pnpm version-packages` (lockstep bump of the 17 packages, changelogs and changeset removal). Merging that PR is the only manual step of a normal release.
2. When there are no changesets and the current version is not yet on npm, it runs `pnpm publish:beta -- --tag beta`: gates, automatic `v<version>` tag, Q4 smoke and publication.
3. When there are no changesets and the version is already published, it does nothing, so ordinary pushes stay cheap.
4. If the `NPM_TOKEN` secret is missing, publication is skipped with a notice (the workflow does not fail). Once the secret is configured, trigger it once with `gh workflow run release.yml --ref master` (or the Actions UI).

The repository setting `Actions > General > Allow GitHub Actions to create and approve pull requests` must be enabled so the version action can open the Version Packages PR. CI skips pull requests from `changeset-release/master` (the bot PR only bumps versions/changelogs; workflows from bot PRs may require manual approval, and full gates run on `master` after merge and in Release).

### Manual fallback

The **Publish beta** workflow (`workflow_dispatch`) runs `pnpm publish:beta -- --tag beta` directly with the same gates and PostgreSQL service. Local authenticated release is also possible:

```sh
pnpm publish:beta              # publishes all 17 at the lockstep version with --tag beta
pnpm publish:beta -- --dry-run
```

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

Check that `beta` points to the published version for all 17 packages. `latest` does not point to a prerelease once a stable version exists; for a brand-new package npm forces `latest` to the first published version even when publishing with `--tag beta` and does not allow removing it. Also confirm the scaffolded app was downloaded from the `v<version>` tag (use `--debug` if needed) and that its `package.json` contains the exact published FlexiCMS version. Do not promote to `latest` as part of the beta spec; promotion is a later explicit action (`npm dist-tag add <pkg>@<version> latest`, documented for the future).

Registry propagation is eventually consistent: `publish:beta` publishes all packages first and then verifies the `beta` dist-tag in a single polling block (default up to 60 attempts every 5 s; tune with `PUBLISH_VERIFY_ATTEMPTS`/`PUBLISH_VERIFY_DELAY_MS`). Trusted publishing is not configured yet, so workflows do not request `id-token`; add `id-token: write` when migrating to OIDC/NPM_TOKEN-free publishing.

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
