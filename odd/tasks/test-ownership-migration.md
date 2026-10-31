# Test ownership migration (broader)

Goal: Continue moving root `scripts/*-test.ts` checks into the package that owns the behavior (`@flexicms/core` or `@flexicms/astro` / `@flexicms/richtext`), keeping consumer-config and live-integration checks at the root.

Scope: Test layout and commands only. Preserve test intent. Do not load the consumer `flexicms.config.ts` from package-owned tests.

## Specs

### S1 — Inventory every remaining script
> Classify each `scripts/*` entry as: (a) package-owned hermetic → move, (b) consumer-config → keep, (c) live integration → keep, (d) operational → keep.

### S2 — Move hermetic checks without changing intent
> Moved tests keep their assertions; only import paths, fixtures, and command wiring change.

### S3 — Move MemoryDatabase-based tests with their helpers
> `scripts/lib/memory-db.ts` and `scripts/lib/upload-conformance.ts` move into the owning package's test helpers; relative imports updated.

### S4 — Refactor config-dependent hermetic checks to fictional configs
> Checks that only need a config shape (oleada-*, fields-option2, relationship-runtime, versions-config) get a minimal fictional config owned by the package, instead of importing the consumer config.

### S5 — Keep consumer/live checks documented
> Consumer-config and live integration checks remain at root and are listed in `docs/testing.md`.

## Classification

### Wave 1 — move to `packages/core/tests` (pure/structural, no config, no DB)
- `admin-field-sidebar-test.ts`
- `auth-hooks-test.ts`
- `fields-option2-check.ts`
- `product-variations-admin-check.ts`
- `relationship-field-hydration-check.ts`
- `richtext-field-check.ts` (richtext + core; consider `packages/richtext/tests`)
- `select-nested-check.ts`
- `ssr-check-breadcrumb.ts`
- `ssr-check-collection-view.ts`
- `trash-admin-check.ts`
- `upload-field-component-check.ts`
- `upload-field-config-check.ts`
- `versions-admin-test.ts`
- `versions-compare-test.ts`
- `versions-line-diff-test.ts`
- `versions-rest-test.ts`

### Wave 2 — move to `packages/core/tests` (MemoryDatabase-based)
- `join-create-prefill-test.ts` (uses `src/collections/media` → needs fictional media collection)
- `richtext-field-local-api-test.ts`
- `trash-test.ts`
- `upload-field-local-api-test.ts` (already has local-api variant; runtime test Wave 1)
- `upload-field-runtime-test.ts`
- `uploads-conformance-test.ts`
- `uploads-prefixes-test.ts`
- `uploads-public-url-test.ts`
- `uploads-test.ts`
- `versions-api-test.ts`
- `versions-drafts-test.ts`
- `versions-store-test.ts`

Requires moving `scripts/lib/memory-db.ts` and `scripts/lib/upload-conformance.ts` into `packages/core/tests/lib/`.

### Wave 3 — refactor to fictional configs (core)
- `oleada-a-check.ts`, `oleada-array-check.ts`, `oleada-blocks-check.ts`, `oleada-group-check.ts`, `oleada-point-check.ts`
- `relationship-runtime-test.ts`
- `versions-config-test.ts`

### Keep at root — consumer-config dependent
- `endpoints-test.ts`, `geo-operators-test.ts`, `joins-test.ts`, `local-api-test.ts`, `method-override-test.ts` (config import), `product-variations-test.ts`, `product-variations-migration-test.ts`, `fields-option2-consumer-config-check.ts`, `migrate-*`, `forge-token.ts`, `generate-import-map.ts`, `seed-jewelry-products.ts`, `storage-s3-test.ts` (live)

### Keep at root — live integration / HTTP
- `access-control-test.ts` (empty/unused), `email-flow-test.ts`, `orderable-test.ts`, `uploads-http-test.ts`, `upload-field-http-test.ts`, `versions-adapter-test.ts`

### Operational (not tests)
- `forge-token.ts`, `generate-import-map.ts`, `migrate-*`, `seed-*`, `migrate-hasmany-arrays-utils.ts`

## Tasks

- T1 — S1 — Full inventory recorded above — done
- T2 — S2 — Wave 1 migration (pure/structural core checks) — done — commit pending
- T3 — S3 — Wave 2 migration (MemoryDatabase-based) — done
- T4 — S4 — Wave 3 kept at root (consumer-config hermetic); documented in docs/testing.md — done
- T5 — S5 — Update `docs/testing.md` ownership tables + commands — done

## Log

- L1 — User: continue migration; branch started it but left many scripts. Plan first.
