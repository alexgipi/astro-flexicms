# Tasks Distribución — `@flexicms/upgrade`

Checklist de ejecución. Ver `plan.md` para el enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-12-30
- **Estado:** 🚧 F1–F5 completadas y verificadas (2026-12-30: paquete, manifiesto, lógica, matriz 17, entrada del manifiesto sincronizada automáticamente en `version-packages`, tests 63/63, upgrade real beta.3→beta.5 y gates del monorepo en verde); F6 (release `0.1.0-beta.6` + `dlx` desde el registry) pendiente

## Fase F1 — Paquete `packages/upgrade` (P1–P3)

- [x] Scaffolding de `packages/upgrade`: `package.json` lockstep `0.1.0-beta.5`, `bin["flexicms-upgrade"]`, build con `scripts/build-package.mjs`, `files` acotado, `engines.node`, `publishConfig.access: "public"`, README/LICENSE y metadatos P3 de npm-packages.
- [x] Export programático `runUpgradeCLI(argv, options)` con IO y runner de instalación inyectables; entry fino `bin/cli.js` (patrón de `@flexicms/cli`). Evidencia: `src/index.ts` (`UpgradeOptions` con `io`/`confirm`/`fetchDistTags`/`runInstall`/`nodeVersion`/`interactive`/`manifest`), `src/cli.ts` → `dist/cli.js` con shebang.
- [x] Parseo de flags: `--tag`, `--version`, `--dry-run`, `--yes` y `--help` con uso. Evidencia: `parseUpgradeArgs`/`USAGE` + `tests/cli.test.ts`.

## Fase F2 — Manifiesto de compatibilidad (M1–M4)

- [x] `compatibility.json` append-only con seed `0.1.0-beta.3`, `beta.4` y `beta.5` (node/astro/`@astrojs/node`/`@astrojs/svelte`/tiptap según los tags `v0.1.0-beta.*` del repo). Evidencia: `src/compatibility.json` (stacks extraídos de los tags v0.1.0-beta.3/4/5 de `templates/basic/package.json`), copiado a `dist/` por el build (`MIXED_PACKAGES`).
- [x] Lectura y validación del manifiesto: target sin entrada → error con versiones soportadas (M4); soporte de `notes`/`manualSteps` por versión (M3). Evidencia: `src/manifest.ts` + `tests/manifest.test.ts`.

## Fase F3 — Lógica de upgrade (D1–D3, T1–T5, S1–S5)

- [x] Detección de proyecto por dependencias `@flexicms/*` en cualquier grupo (o `flexicms.config.ts`); error claro si no se detecta (D1). Evidencia: `src/detect.ts` + tests (incluida detección solo por config).
- [x] Resolución de target: canal según prerelease/estable + dist-tags de `@flexicms/core`, flags `--tag`/`--version`/`--dry-run`/`--yes`, aviso si hay versiones `@flexicms/*` mezcladas (D2, D3). Evidencia: `src/registry.ts`, `src/versions.ts` + `tests/{cli,versions}.test.ts`; verificado contra el registry real (beta → 0.1.0-beta.5).
- [x] Transformación pura del `package.json`: solo claves gestionadas (T2), conservación total del resto incluidos campos desconocidos y orden (T1, T3), script `flexicms` solo si `@flexicms/cli` está y falta (T4), idempotencia (T5). Evidencia: `src/transform.ts` + `tests/transform.test.ts`.
- [x] Preflight de Node antes de escribir (S1) y escritura atómica con formato preservado (S4). Evidencia: `nodeSatisfies` (S1), `src/format.ts` + escritura temporal+rename; tests de preflight y de formato (2/4 espacios, tabs, CRLF, newline).
- [x] UX: diff legible + confirmación (S2), detección de gestor con allowlist (S3), resumen con próximos pasos y notas del manifiesto. Evidencia: `src/diff.ts`, `src/package-manager.ts`, resumen en `src/index.ts` (recuerda `flexicms migrate:status`); tests de confirmación declinada, no-TTY sin `--yes`, allowlist por gestor e instalación fallida.

## Fase F4 — Integración en la distribución (I1–I3)

- [x] Matriz 16 → 17: `upgrade` en `PUBLISHABLE_PACKAGES` (y listas de build/audit), `EXPECTED_COUNT = 17` en `publish-beta.mjs`, tarball del paquete en `smoke-packages.mjs` y `smoke-app.mjs`, `@flexicms/upgrade` en el grupo `fixed` de Changesets. Evidencia: `scripts/lib/packages.mjs`, `scripts/build-packages.mjs`, `scripts/audit-imports.mjs`, `scripts/{smoke-packages,smoke-app,publish-beta}.mjs`, `.changeset/config.json`.
- [x] `RELEASING.md` y `specs/distribution/npm-packages/` actualizados a 17 paquetes (P1/P2/B1/V1/V3/Q1/Q4). Evidencia: `RELEASING.md` (17 + sección "Compatibility manifest entry"), `specs/distribution/npm-packages/spec.md`.
- [x] Nota en `packages/create-flexicms-app/AGENTS.md`: el upgrade de proyectos existentes vive en `@flexicms/upgrade`, no en `create-flexicms-app`.
- [x] Procedimiento/gate de release que añade la entrada de compatibilidad de la nueva versión en el mismo commit de versionado (I3): `version-packages` encadena `changeset version && node scripts/sync-compatibility-manifest.mjs`, que deriva el stack del root `package.json` (`engines.node`, pins exactos de `astro`/`@astrojs/*` y pin común de `@tiptap/*`) y appendea la entrada si falta (idempotente, formato de tabs preservado); el gate de `validate:packages` sigue fallando sin entrada como red de seguridad. Evidencia: `scripts/sync-compatibility-manifest.mjs` + `packages/upgrade/tests/sync-manifest.test.ts` (8 tests, 63/63), `package.json` (`version-packages`), gate en `scripts/validate-packages.mjs` (falla sin entrada — verificado) + procedimiento documentado en `RELEASING.md`.

## Fase F5 — Tests y validación pre-release (Q1–Q3)

- [x] Q1: unit de la transformación pura (conservación de deps/scripts extra del usuario, solo claves gestionadas, Tiptap de usuario alineado, `engines.node`, idempotencia, formato) y de la sincronización del manifiesto en el versionado. Evidencia: `tests/{transform,manifest,versions,package-manager,sync-manifest}.test.ts`.
- [x] Q2: CLI con fixtures y runner inyectable (`--dry-run`, `--yes`, sin proyecto FlexiCMS, app manual, target inexistente, Node insuficiente). Evidencia: `tests/cli.test.ts` (21 tests: además no-TTY, confirmación declinada, canal latest/estable, gestores yarn/npm, instalación fallida, workspace:*).
- [x] Q3: upgrade real desde `dist` de una app beta.3 y de una beta.3 con deps/scripts extra del usuario; `pnpm install` + `pnpm dev` + `/api/flexicms/health` OK. Evidencia (2026-12-30): apps generadas con `pnpm dlx create-flexicms-app@0.1.0-beta.3` (registry npm + template del tag v0.1.0-beta.3), `--dry-run` sin tocar nada, upgrade `--yes` beta.3→beta.5 (Node 22.23.4, registry real), flujo `pnpm dlx <tarball> --yes` con detección por user-agent → `pnpm install` (589 paquetes), extras preservados (`lodash`, `custom:foo`, `@astrojs/mdx` con aviso, `@tiptap/extension-underline` alineada a 3.35.3), idempotencia real y `astro dev` con `/api/flexicms/health` 200 + `/admin/create-first-user` 200.
- [x] Gates del monorepo con 17 paquetes: `pnpm typecheck`, `build:packages`, `validate:packages`, `smoke:packages`, `test:packages`, `smoke:app`. Evidencia: `validate:packages` 17/17 (publint/attw/auditoría + gate I3), `smoke:packages` 160 imports Node + 173 entrypoints TS (NodeNext+Bundler), `smoke:app` completo (app+BD PostgreSQL real), `test:packages` todas las suites en verde, typecheck raíz y de `templates/basic`. Tras añadir `sync-compatibility-manifest.mjs`: `pnpm --filter @flexicms/upgrade test` 63/63, `pnpm --filter @flexicms/upgrade typecheck` y E2E de `pnpm version-packages` en worktree desechable (beta.6 generada con entrada en el manifiesto).

## Fase F6 — Release `0.1.0-beta.6` (I2, Q4, DoD)

- [ ] Changeset; versionado lockstep y publicación por el flujo estándar (tag `v0.1.0-beta.6`). La entrada `0.1.0-beta.6` del manifiesto la genera `version-packages` (`scripts/sync-compatibility-manifest.mjs`) en el mismo commit de versionado; el gate I3 de `validate:packages` falla si no existe.
- [ ] Verificar dist-tags en npm: `beta -> 0.1.0-beta.6` en los 17 paquetes.
- [ ] Prueba real: `pnpm dlx @flexicms/upgrade@beta --yes` sobre una app beta.3 → beta.6 con stack coordinado y `pnpm dev` OK.
- [ ] Cerrar DoD de `spec.md`, actualizar `plan.md`, `tasks.md` y `specs/README.md` en el mismo commit.
