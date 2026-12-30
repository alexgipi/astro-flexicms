# Tasks Distribución — `@flexicms/upgrade`

Checklist de ejecución. Ver `plan.md` para el enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-12-30
- **Estado:** 📐 Propuesta — contrato y enfoque definidos; sin implementación

## Fase F1 — Paquete `packages/upgrade` (P1–P3)

- [ ] Scaffolding de `packages/upgrade`: `package.json` lockstep `0.1.0-beta.5`, `bin["flexicms-upgrade"]`, build con `scripts/build-package.mjs`, `files` acotado, `engines.node`, `publishConfig.access: "public"`, README/LICENSE y metadatos P3 de `npm-packages`.
- [ ] Export programático `runUpgradeCLI(argv, options)` con IO y runner de instalación inyectables; entry fino `bin/cli.js` (patrón de `@flexicms/cli`).
- [ ] Parseo de flags: `--tag`, `--version`, `--dry-run`, `--yes` y `--help` con uso.

## Fase F2 — Manifiesto de compatibilidad (M1–M4)

- [ ] `compatibility.json` append-only con seed `0.1.0-beta.3`, `beta.4` y `beta.5` (node/astro/`@astrojs/node`/`@astrojs/svelte`/tiptap según los tags `v0.1.0-beta.*` del repo).
- [ ] Lectura y validación del manifiesto: target sin entrada → error con versiones soportadas (M4); soporte de `notes`/`manualSteps` por versión (M3).

## Fase F3 — Lógica de upgrade (D1–D3, T1–T5, S1–S5)

- [ ] Detección de proyecto por dependencias `@flexicms/*` en cualquier grupo (o `flexicms.config.ts`); error claro si no se detecta (D1).
- [ ] Resolución de target: canal según prerelease/estable + dist-tags de `@flexicms/core`, flags `--tag`/`--version`/`--dry-run`/`--yes`, aviso si hay versiones `@flexicms/*` mezcladas (D2, D3).
- [ ] Transformación pura del `package.json`: solo claves gestionadas (T2), conservación total del resto incluidos campos desconocidos y orden (T1, T3), script `flexicms` solo si `@flexicms/cli` está y falta (T4), idempotencia (T5).
- [ ] Preflight de Node antes de escribir (S1) y escritura atómica con formato preservado (S4).
- [ ] UX: diff legible + confirmación (S2), detección de gestor con allowlist (S3), resumen con próximos pasos y notas del manifiesto.

## Fase F4 — Integración en la distribución (I1–I3)

- [ ] Matriz 16 → 17: `upgrade` en `PUBLISHABLE_PACKAGES` (y listas de build/audit), `EXPECTED_COUNT = 17` en `publish-beta.mjs`, tarball del paquete en `smoke-packages.mjs` y `smoke-app.mjs`, `@flexicms/upgrade` en el grupo `fixed` de Changesets.
- [ ] `RELEASING.md` y `specs/distribution/npm-packages/` actualizados a 17 paquetes (P1/P2/B1/V1/V3/Q1/Q4).
- [ ] Nota en `packages/create-flexicms-app/AGENTS.md`: el upgrade de proyectos existentes vive en `@flexicms/upgrade`, no en `create-flexicms-app`.
- [ ] Procedimiento/gate de release que exige añadir la entrada de compatibilidad de la nueva versión en el mismo commit de versionado (I3).

## Fase F5 — Tests y validación pre-release (Q1–Q3)

- [ ] Q1: unit de la transformación pura (conservación de deps/scripts extra del usuario, solo claves gestionadas, Tiptap de usuario alineado, `engines.node`, idempotencia, formato).
- [ ] Q2: CLI con fixtures y runner inyectable (`--dry-run`, `--yes`, sin proyecto FlexiCMS, app manual, target inexistente, Node insuficiente).
- [ ] Q3: upgrade real desde `dist` de una app beta.3 y de una beta.3 con deps/scripts extra del usuario; `pnpm install` + `pnpm dev` + `/api/flexicms/health` OK.
- [ ] Gates del monorepo con 17 paquetes: `pnpm typecheck`, `build:packages`, `validate:packages`, `smoke:packages`, `test:packages`, `smoke:app`.

## Fase F6 — Release `0.1.0-beta.6` (I2, Q4, DoD)

- [ ] Changeset + entrada `0.1.0-beta.6` en el manifiesto; versionado lockstep y publicación por el flujo estándar (tag `v0.1.0-beta.6`).
- [ ] Verificar dist-tags en npm: `beta -> 0.1.0-beta.6` en los 17 paquetes.
- [ ] Prueba real: `pnpm dlx @flexicms/upgrade@beta --yes` sobre una app beta.3 → beta.6 con stack coordinado y `pnpm dev` OK.
- [ ] Cerrar DoD de `spec.md`, actualizar `plan.md`, `tasks.md` y `specs/README.md` en el mismo commit.
