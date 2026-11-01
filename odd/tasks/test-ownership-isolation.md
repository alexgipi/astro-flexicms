# Test ownership and isolation

Goal: Put each test with the FlexiCMS layer whose behavior it verifies, while retaining consumer-specific checks in the consumer app.
Scope: Test layout and commands only; preserve test intent and avoid loading the consumer config from package-owned tests.

## Specs

### S1 — Place tests by package ownership
> “Deberían bibir en el package de flexicms/core o en el package de la integración con astro no?”

Inventory the current scripts and assign each test to the package or consumer application that owns the behavior under test. Move only tests whose behavior belongs to `@flexicms/core` or `@flexicms/astro`; consumer-specific and cross-package checks remain appropriately at the root or in their owning package.

### S2 — Split core and Astro integration coverage
> “Quiza realmente algunos deberían vivir en el core y otros en la integración.”

Keep core behavior tests independent of Astro. Keep Astro integration behavior tests with `@flexicms/astro`. Do not move tests solely because they import a package.

### S3 — Avoid accidental dependence on the consumer config
> “Ademas creo que los tests intentan cargar la config original.”

Package-owned tests must not load the consumer project's `flexicms.config.ts`; tests that intentionally exercise the consumer application may use its config.

### S4 — Use package-owned test fixtures
> “Y no se si tiene sentido hacer eso o si seria mejor para los tests dentro de los paquetes tener algo ficticio dentro del propio package.”

Use minimal fictional configs and test adapters/fixtures owned by a package for its tests, instead of depending on consumer collections/configuration.

## Inventory

- `packages/plugin-stripe`, `packages/plugin-messages`, and `packages/richtext` already had package-local suites. `packages/core` and `packages/astro` now own their isolated unit/SSR tests.
- Six hermetic core tests (context, collection/field/global hooks, root afterError hooks, and plugins) live in `packages/core/tests`; their root command names route to package commands. Two pure Astro SSR checks (DocForm and GlobalView) live in `packages/astro/tests`; cross-layer SSR checks remain at the root.
- `scripts/product-variations-*` and `scripts/join-create-prefill-test.ts` import consumer collections under `src/collections`; they are consumer-owned, not generic core tests.
- `admin-field-sidebar-test.ts`, `fields-option2-check.ts`, and `upload-field-config-check.ts` use synthetic configs. The real consumer `pages` configuration checks are isolated in `fields-option2-consumer-config-check.ts`.
- Intentional consumer-config imports remain in app/schema or live integration checks, including `endpoints-test.ts`, `geo-operators-test.ts`, `joins-test.ts`, `local-api-test.ts`, `oleada-*-check.ts`, `relationship-runtime-test.ts`, `uploads-http-test.ts`, `versions-config-test.ts`, and `fields-option2-consumer-config-check.ts`.
- Several root scripts use `TEST_BASE` with a default of `http://localhost:4321`, or conditionally exercise `DATABASE_URL`/`MONGO_URI`; these are integration/E2E or live conformance checks, not hermetic package unit tests.
- Migration, seed, import-map generation, and other operational scripts under `scripts/` are not tests and are out of scope.
- Root `test` is a hand-maintained consumer workflow and does not run every declared `test:*` command. `test:packages` is the explicit package-only aggregate; do not silently make live checks part of it.

## Tasks

- T1 — S1–S4 — Inventory scripts, test imports, runtime dependencies and command coverage; record the ownership map — done — commit: `5d627b8`
- T2 — S1–S4 — Add package-owned test suites for the isolated core and Astro behavior; retain and cover consumer entry points — done — commits: `dc7ed1e` (core), `d693529` (Astro)
- T3 — S1–S4 — Original separate Astro-suite task, superseded by combined package-suite task T2 — dropped
- T4 — S1–S4 — Keep consumer/cross-package tests in their appropriate home and remove package-test reliance on the consumer config — done — commit: `5d627b8`
- T5 — S1–S4 — Align root/workspace test commands and docs with the resulting test ownership; run applicable checks — done — commit: `5d627b8`

## Log

- L1 — “Hola, tengo los scripts de tesets en el proyecto consumidor, pero creo que no está bien. Deberían bibir en el package de flexicms/core o en el package de la integración con astro no? Revisa la estructura y los scripts. Quiza realmente algunos deberían vivir en el core y otros en la integración. Ademas creo que los tests intentan cargar la config original. Y no se si tiene sentido hacer eso o si seria mejor para los tests dentro de los paquetes tener algo ficticio dentro del propio package. Que crees? De momento no toques codigo, solo entiende el problema, y proponme la mejor solucion.”
- L2 — Moved six hermetic core tests and two Astro SSR checks into their owning packages, retaining root command names via package aliases. `@flexicms/core` tests, `@flexicms/astro` tests, the root SSR suite, and the core root aliases passed. A combined Git diff/check-status/stat command timed out at 10 seconds and was not retried.
- L3 — Owner authorized splitting the unpushed initial combined commit by package. Replacement commits: `dc7ed1e` (core, 21 authored changed lines) and `d693529` (Astro, 30 authored changed lines). No remote history was affected.
- L4 — Replaced unnecessary consumer-config dependencies with synthetic configs in the generic Admin sidebar, fields option 2, and upload-field checks. Extracted the application-specific `pages` assertions into a dedicated consumer-config smoke script. Baseline and post-change commands passed.
- L5 — Commit `5d627b8` adds `test:packages`, documents test ownership/commands, and wires the consumer-config smoke into `test:fields:option2`. Package aggregate, core aliases, SSR alias, and all affected fixture/config tests passed. The full root `pnpm test` was not run because it includes live app/server checks. The earlier Git diff/check-status/stat command timeout remains the only failed/unavailable check.
