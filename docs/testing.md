# Test suites

FlexiCMS package tests live with the package that owns the behavior. Consumer-specific checks stay at the workspace root, where they can deliberately verify the application's `flexicms.config.ts` and collections.

## Quick commands

| Command | What it runs |
| --- | --- |
| `pnpm test:packages` | Package-owned suites for core, Astro, Stripe, Messages, and Rich Text. These do not use the consumer's `flexicms.config.ts`. |
| `pnpm test:ssr` | Astro package SSR checks plus the remaining cross-package SSR checks at the root. |
| `pnpm test:fields:option2` | Generic field checks with a synthetic config, followed by the consumer-specific `pages` config smoke check. |
| `pnpm test` | The existing consumer-oriented aggregate. It is separate from `test:packages`; some included root tests require a configured app, database, or running Astro server. |

Use the narrower package command when changing a package. For consumer/API checks, follow the requirements of the individual `test:*` script; HTTP scripts generally use `TEST_BASE` and default to `http://localhost:4321`.

## Ownership rules

- **Core behavior** belongs in `packages/core/tests`. Use a minimal fictional `FlexiCmsConfig` and an in-memory or otherwise test-owned adapter. Do not import the consumer's root config just to get collections or a database adapter.
- **Astro integration behavior** belongs in `packages/astro/tests`. Structural SSR checks may inspect package source files, but should not depend on the consumer config.
- **Consumer behavior** belongs at the root when it verifies this app's actual collections, plugins, or configuration. Keep those config checks explicit and separate from generic package tests.
- **Cross-package and live integration checks** stay at the root unless they can be split cleanly by behavior. Tests requiring a server or a live adapter are not part of `test:packages`.

The root aggregate is a selected consumer workflow, not an exhaustive runner for every declared `test:*` command. Run package suites with `pnpm test:packages` and invoke other scripts explicitly when their documented environment is available.


## Consumer-config hermetic checks (intentionally at root)

These checks are hermetic (no live server/DB) but depend on the consumer
application's real `flexicms.config.ts` and `src/collections`. They stay at
the workspace root by design; do not move them into a package without first
refactoring them to a fictional config.

- `scripts/oleada-a-check.ts`, `oleada-array-check.ts`, `oleada-blocks-check.ts`,
  `oleada-group-check.ts`, `oleada-point-check.ts`
- `scripts/relationship-runtime-test.ts`
- `scripts/versions-config-test.ts`
- `scripts/join-create-prefill-test.ts`, `scripts/product-variations-test.ts`,
  `scripts/product-variations-migration-test.ts`


## Root `test/` layout (proof of concept)

A lightweight `test/<area>/` directory (Payload-style) holds integration-style
checks for a single area using a fictional config. These are hermetic and do
not import the consumer app config.

- `test/fields/config.ts` — minimal fictional `FlexiCmsConfig`.
- `test/fields/int.spec.ts` — integration check for the `fields` area.
- Run with `pnpm test:fields:int` (vitest).

## App-level tests

FlexiCMS ships no application-specific tests. Checks that depended on this
demo app's collections (`product-variations-*`, `join-create-prefill`,
`seed-jewelry-products`) were removed; application authors own those.
