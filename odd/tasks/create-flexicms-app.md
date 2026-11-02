# create-flexicms-app

Objective: Scaffold standalone FlexiCMS Astro projects from the complete `templates/basic` app.
Branch: `feat/create-flexicms-app` | Delivery: `ask-on-risk` | Tests: Vitest

## Specs

S1. The CLI scaffolds new projects with `--name`, `--template`, `--db`, `--db-connection-string`, `--flexicms-version`, `--no-deps`, `--no-git`, `--debug`, `--help`, and package-manager flags.
S2. User wording: “A mi me interesa copiar todo el proyecto del template.” Copy the complete selected template, not only its `src` directory.
S3. Preserve the supported database choices `postgres` and `mongodb`; the generated `flexicms.config.ts` must use the selected adapter.
S4. Scope decision: “Solo proyectos nuevos (recomendado)”. Do not add a CLI flow that mutates an existing Astro application; that integration belongs in CMS documentation for now.
S5. Replace `workspace:` dependency specifiers for FlexiCMS packages with the resolved published version in every dependency group.
S6. Preserve `.env.example` values supplied by the user and generate `.env` with the selected database URL and a FlexiCMS secret. Supplied example:

```env
DATABASE_URL=postgres://postgres:YOUR_POSTGRES_PASS@127.0.0.1:5432/flexicms-template-basic
SMTP_HOST=YOUR_SMTP_HOST_HERE
SMTP_PORT=587
SMTP_USER=smtpUser@example.com
SMTP_PASS=YOUR_SMTP_PASS_HERE
```

S7. Initialize Git unless `--no-git`.
S8. Bundle the complete `templates/basic` project into the CLI package for offline scaffolding while excluding local secrets and generated content (`.env`, `node_modules`, `.astro`, `dist`, and `uploads`).
S9. User wording: “No quiero referencias al paquete de payload en ningun sitio.” Keep end-user CLI/package/docs FlexiCMS-specific and remove the obsolete framework-integration surface.
S10. Build the CLI with SWC and test the actual packaged template/scaffolding path.

## Tasks

T1. [S1, S4, S9] Remove the obsolete existing-framework integration surface and align package API, help, and README with standalone FlexiCMS scaffolding. Route: parent inline (writer repository preparation unavailable). Status: done. Evidence: Vitest 2 files/5 tests passed; package typecheck passed; user-facing README/AGENTS/source grep found no Payload references. Commit: pending.
T2. [S2, S8] Remove remote example/template flows and bundle/copy the complete safe `basic` template from the published CLI package. Route: parent inline. Status: done. Evidence: build passed (clean, full-template pack, typecheck, SWC); Vitest 3 files/6 tests passed; bundled package tree has full app files and excludes `.env`, `node_modules`, `.astro`, `dist`, `uploads`, `.git` (260 KB). Commit: pending.
T3. [S3, S5, S6, S7] Make the generated app honor the selected database, replace workspace versions across dependency groups, preserve the documented environment example, and initialize Git. Route: parent inline. Status: done. Evidence: all 5 package test files/10 tests pass; package typecheck, `templates/basic` typecheck, and SWC package build pass. Commit: pending.
T4. [S10] Run focused tests, package build, and an isolated packaged-CLI smoke test; record results. Route: parent inline. Status: done. Evidence: full package tests 5 files/10 tests; package/template typechecks and build passed; built `--help` ran; generated new app from bundled template with `--no-deps --no-git`; npm pack dry-run verified 92 files/263,232 unpacked bytes with complete template and no test/build sources or `.env`. Commit: pending.

## Log

L1. User request (verbatim):
> En esta rama he creado el package para crear apps de flexicms. Está inspirado casi al completo de el de payloadCMS.
> https://github.com/payloadcms/payload/tree/main/packages/create-payload-app
>
> Analiza lo que tengo y lo que tiene payload. Así está bien? Quiero que sea todo adaptado a mi caso de flexicms. No quiero referencias al paquete de payload en ningun sitio. Lo ves bien? Cambiarias algo? Que se puede mejorar? Además por ahora este repo no es publico, para poder descargar de templates o examples lo suyo es que el cms sea open source no?

L2. User follow-up (verbatim):
> Pero lo que copia de blank es el copiado desde el propio paquete, solo lo de @packages/create-flexicms-app/src/scripts/pack-template-files.ts el resto de plantillas payload no lo hace de esa forma. Entiendo que hacerlo con todas sería demasiado. Pero estoy pensando. Realmente si solo copia el src yo necesito esto? A mi me interesa copiar todo el proyecto del template. Parece que esto es más para ser usado en un proyecto ya existente. Pero no se si es necesario en mi caso.

L3. User implementation request (verbatim):
> Corrigelo, dejalo bien limpito para el caso de flexicms. Y de momento no se si es necesario cubrir el caso de meter flexicms en un proyecto de astro ya existente. Eso en la documentacion del cms ya se especificara. Realmnente es solo añadir la integracion de flexicms en el astro.config.mjs y crear el flexicms.config.ts
>
> Crees que valdria la pena cubrir ese caso? O almenos no por ahora?

L4. User supplied the safe environment-example contents verbatim after the environment file read was blocked:
> Esto es:
> DATABASE_URL=postgres://postgres:YOUR_POSTGRES_PASS@127.0.0.1:5432/flexicms-template-basic
> SMTP_HOST=YOUR_SMTP_HOST_HERE
> SMTP_PORT=587
> SMTP_USER=smtpUser@example.com
> SMTP_PASS=YOUR_SMTP_PASS_HERE

L5. Scope selection: “Solo proyectos nuevos (recomendado)”. Existing Astro project initialization is deferred; the user selected standalone scaffolding.
L6. Plan: bundle the complete `templates/basic` app in the CLI package so scaffolding does not depend on anonymous access to this private repository. Exclude the local `.env` and generated directories from the bundle.
L7. Engram mirror is pending: `mem_save` failed because the repository identity binding could not be read, even with explicit project and cwd. Local feature document remains authoritative; retry only when the binding is available.
L8. Worker delegation for T1 was unavailable: repository preparation failed on three valid handoff attempts. No child source edits were made; parent continues inline because no native Agent tool is available.
L9. T1 test-first evidence: added `src/utils/messages.spec.ts`; `pnpm --filter create-flexicms-app exec vitest run src/utils/messages.spec.ts` via `cmd.exe` failed as expected because current help still documents the existing-framework flow and lacks the new-app wording. Direct WSL `pnpm` invocation failed before test execution (`node: not found`); repository instruction is to run pnpm through `cmd.exe`.
L10. T1 implementation in progress: README and package guidance now document standalone creation; `main.ts` no longer queries the registry before `--help` or routes existing example/framework flows, and `types.ts` no longer exposes Next/TanStack adapter types. Help text has been rewritten for the standalone CLI. The stale Next/TanStack command/update API, AST transformations, agent-config scaffolding, and dependencies were removed. The example and remote template download helpers remain until T2.
L11. Verification incident: `pnpm --filter create-flexicms-app test` and `typecheck` were mistakenly launched in parallel; both attempted a workspace install/lock update. Typecheck passed, while the test command failed before starting Vitest due EPERM renaming the concurrent `pnpm-lock.yaml` temp file. Re-ran the test command serially; it passed (2 files, 5 tests).
L12. T1 closed: standalone help regression test passed; package typecheck passed; grep of package source, README, and AGENTS found no direct reference to the upstream CMS name. T1 is complete; only standalone-generation and bundling work remains.
L13. T2 test-first evidence: added `src/lib/template-files.spec.ts`; focused Vitest run failed as expected because `copyTemplateFiles` does not exist yet. The fixture asserts the complete project files are copied while `.env`, generated directories, and uploads are excluded.
L14. T2 implementation in progress: introduced a safe whole-template copy helper, changed the pack script to bundle `templates/basic`, added a clean build script, and simplified template types to local standalone starters. `createProject()` now resolves and copies the packaged template, with a development-source fallback and a non-empty destination refusal. Main CLI flags and environment helper no longer include local-template, branch, dry-run, or plugin modes. Remote example/template helpers and the tar dependency are removed.
L15. First package build reached template packing, then typecheck failed because `manage-env-files.spec.ts` still passed the removed `template` option at five call sites. Those stale arguments were removed.
L16. `cmd.exe /c "pnpm --filter create-flexicms-app build"` passed: clean, whole-template pack, typecheck, and SWC compiled 18 source files. Full package tests passed (3 files, 6 tests). Structural bundle checks passed: full Astro/FlexiCMS project files present; `.env`, `node_modules`, `.astro`, `dist`, `uploads`, and `.git` absent; bundle size 260 KB.
L17. T2 closed; T3 begins to wire the selected database through `.env` and `flexicms.config.ts`, and replace `workspace:` references in all dependency groups.
L18. T3 test-first setup: added tests for chosen DB type + SMTP preservation in `.env`, dependency rewriting across dependencies/devDependencies/optionalDependencies while preserving pinned and unrelated dependencies, and adapter selection in the generated config.
L19. T3 RED evidence: the focused Vitest command ran 3 files/7 tests; exactly the 3 new cases failed as expected (missing DB type in `.env`, adapter switch in template config, and incorrect workspace dependency rewriting); 4 pre-existing env tests passed.
L20. T3 implementation in progress: rewrote `.env` normalization to preserve SMTP values, apply the selected database type/URL, and keep `.env.example` unchanged; changed template config to select Mongo/Postgres, require a generated secret, and removed a personal SMTP fallback; corrected Mongo/Postgres connection defaults; updated package.json rewriting across dependency groups without replacing pinned versions. No GREEN run yet.
L21. Environment tool also blocked writing `templates/basic/.env.example` despite the user supplying its complete safe contents. No alternate access was attempted. Leave that source example untouched; the generator adds `FLEXICMS_DB_TYPE` to the new `.env`, so the selected adapter still works.
L22. First post-implementation focused test run was blocked by a syntax error in the new PostgreSQL connection-prefix entry (missing comma), before those suites could execute; the template config test passed. Fixed the syntax and reran; config and dependency-group tests now pass, while five environment tests fail because expected output must include the new DB-type line and the SMTP fixture used a literal `\\n` instead of line breaks.
L23. Updated the environment expectations to reflect preserved source order and corrected the fixture delimiter; the focused DB/env/config/dependency tests now pass (3 files, 7 tests).
L24. Added a regression test for dependency installation failure so the CLI cannot report success when installs fail.
L25. Test-first RED: focused `create-project.spec.ts` run failed as expected because `installDeps` was not exported and still returned a boolean instead of rejecting.
L26. Implemented rejection propagation for dependency installation failure; `createProject()` now stops the spinner and rethrows instead of continuing to success, and the CLI sets a nonzero exit code on any caught error. The focused install-failure test passed.
L27. `cmd.exe /c "pnpm --filter create-flexicms-app test"` passed: 5 test files, 10 tests.
L28. Package typecheck and `cmd.exe /c "pnpm --filter flexicms-basic typecheck"` both passed. Package build regenerated the final bundle and passed SWC compilation (18 files).
L29. T3 closed: DB selector/env/config, workspace dependency rewriting, and install-failure behavior passed focused and full tests; template and CLI typechecks/build passed. T4 begins with packaged CLI smoke and archive inspection.
L30. Built CLI `--help` smoke passed and `npm pack --dry-run --json` confirmed the full 260 KB template is included without `.env` or generated data. Archive inspection found compiled `*.spec.js` files and build-only `dist/scripts` in the package; a structural grep also caught the help test's framework-name assertion there. Fixed SWC with CLI ignore patterns and rebuilt (16 files).
L31. First post-fix archive/structure assertion scripts failed due to command quoting/`find` precedence, not the package itself. Re-ran with corrected checks; they exposed that SWC `--ignore` patterns did not exclude `.spec.js` or `dist/scripts` (build still emitted both), so the package remains unclean.
L32. Inspected installed SWC CLI behavior and output counts; the ignore patterns are effective (SWC compiles 16 runtime files). The compiled tests/scripts were emitted by the subsequent `tsc` typecheck because the package typecheck script lacked `--noEmit`.
L33. Confirmed `pnpm run clean` removes `dist`. Changed package typecheck to `tsc --noEmit` and rebuilt; SWC compiled 16 runtime files.
L34. Final `npm pack --dry-run --json` check passed: 92 files / 263,232 unpacked bytes, full template included, no test JS, build scripts, source directory, or `.env`. Final dist exclusion checks passed, and built CLI `--help` smoke passed. Isolated create-project smoke remains.
L35. Built CLI generated an isolated standalone app from the bundled template with `--db postgres`, a connection string, `--no-deps`, and `--no-git`. Assertions passed for Astro/FlexiCMS config and collection files, project name, zero remaining `workspace:` dependencies, selected DB type/URL, a fresh 64-character secret, preserved SMTP example values, and no `.git`; the generated test project was removed.
L36. Risk: item 2 (secret handling and packaging). Manual and deterministic checks passed, but independent high-risk verification and native ASSESS were unavailable: verifier delegation could not bind a same-clone worktree, and ASSESS was rejected before authority because the call included inspect-only untracked-selection fields. No review state changed. Engram mirror remains pending because repository identity binding is unavailable.
