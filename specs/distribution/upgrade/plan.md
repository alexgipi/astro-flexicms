# Plan Distribución — `@flexicms/upgrade`

Análisis de brechas frente al contrato (`spec.md`).

- **Última actualización:** 2026-12-30
- **Estado:** 🚧 F1–F5 completadas y verificadas (2026-12-30: paquete `@flexicms/upgrade` con manifiesto seed beta.3–beta.5, transformación pura, matriz 16→17 con gate I3 y entrada del manifiesto sincronizada automáticamente en `version-packages`, tests 63/63, upgrade real beta.3→beta.5 verificado con `pnpm dev` + health y gates del monorepo en verde); F6 (release `0.1.0-beta.6` + `dlx` desde el registry) pendiente

## Decisiones base (2026-12-30)

- **D1 — Paquete dedicado frente a subcomando:** se crea `@flexicms/upgrade` (bin `flexicms-upgrade`) en lugar de un subcomando `upgrade` en `@flexicms/cli` o en `create-flexicms-app`. Motivo: el actualizador debe ejecutarse siempre en su última versión (`pnpm dlx @flexicms/upgrade@beta`), desacoplado del CLI instalado en la app (que puede ser antiguo o no existir); es el modelo de `@astrojs/upgrade`. Coste asumido: la matriz de publicación pasa de 16 a 17 (I1).
- **D2 — Manifiesto embebido frente a template:** el stack coordinado de cada versión vive en un manifiesto append-only dentro del paquete; no se descarga de `templates/basic` ni se consulta GitHub. Motivo: el proyecto puede venir de cualquier template o ser manual y no queda rastro del template usado; además el manifiesto cubre `--version` a releases históricas y admite `notes` por versión.
- **D3 — Transformación selectiva y conservadora:** el `package.json` del proyecto es la base; solo se actualizan claves gestionadas (`@flexicms/*`, `@tiptap/*`, `astro`/adaptadores si existen, `engines.node`, script `flexicms` si falta el CLI). Todo lo demás se conserva tal cual; ningún fichero de fuentes se toca.
- **D4 — Allowlist de gestores:** el comando detecta el gestor y ejecuta un único comando permitido; sin shell arbitrario ni flags del usuario pasados al gestor.
- **D5 — Abort temprano:** preflight de Node antes de cualquier escritura; si el runtime no cumple el nuevo `engines.node`, no se modifica nada (evita apps a medio actualizar).

## Estado actual y brechas (2026-12-30, tras F1–F5)

| Gap | Requisitos | Estado | Evidencia |
| --- | --- | --- | --- |
| G1 — Paquete | P1–P3 | ✅ `packages/upgrade` (`@flexicms/upgrade`, bin `flexicms-upgrade`, `runUpgradeCLI` testeable); matriz de publicación en 17. | `packages/upgrade/`, `scripts/lib/packages.mjs`, `pnpm --filter @flexicms/upgrade test` (63/63) |
| G2 — Manifiesto de compatibilidad | M1–M4 | ✅ `src/compatibility.json` append-only con seed beta.3–beta.5 (stacks de los tags `v0.1.0-beta.*`), embebido en `dist`; validación M4 y `notes`/`manualSteps` M3. La entrada de cada versión (incluida `beta.6`) se genera automáticamente en `version-packages` desde el root `package.json`. | `packages/upgrade/src/{compatibility.json,manifest.ts}`, `tests/manifest.test.ts`, `scripts/sync-compatibility-manifest.mjs`, `tests/sync-manifest.test.ts` |
| G3 — Actualización manual | D2, T2 | ✅ Transformación selectiva e idempotente del `package.json` (`@flexicms/*`, `@tiptap/*`, astro/adaptadores, `engines.node`, script `flexicms`), con diff y confirmación. | `packages/upgrade/src/transform.ts`, `tests/transform.test.ts`, upgrade real beta.3→beta.5 |
| G4 — Detección/UX | D1, D3, S1–S5 | ✅ Detección por deps `@flexicms/*`/config, preflight de Node, allowlist de gestores, escritura atómica con formato. | `packages/upgrade/src/{detect,format,package-manager,index}.ts`, `tests/cli.test.ts` |
| G5 — Integración en release | I1–I3 | ✅ Matriz 17 (`PUBLISHABLE_PACKAGES`, `EXPECTED_COUNT`, build/audit/smokes, Changesets `fixed`), `RELEASING.md` y `specs/distribution/npm-packages/` a 17, gate I3 en `validate:packages` (verificado fallando sin entrada) y entrada del manifiesto sincronizada automáticamente en `version-packages` (`scripts/sync-compatibility-manifest.mjs`, idempotente y append-only). Falta I2: la release que introduce el paquete (`0.1.0-beta.6`). | `scripts/*.mjs`, `package.json` (`version-packages`), `.changeset/config.json`, `RELEASING.md` |
| G6 — Verificación | Q1–Q4 | ✅ Q1–Q3: tests unit+CLI (63/63), upgrade real desde `dist` y vía `pnpm dlx <tarball>` (app beta.3 y app con extras; `pnpm install` + `pnpm dev` + health 200) y gates del monorepo con 17 paquetes. ⏳ Q4: publicación `0.1.0-beta.6` y `dlx` desde el registry (F6). | `packages/upgrade/tests/`, corridas 2026-12-30 |

## Enfoque de implementación (por fases)

1. **F1 — Paquete `packages/upgrade`:** scaffolding (`package.json` lockstep `0.1.0-beta.5`, bin, build con `scripts/build-package.mjs`, README/LICENSE, metadatos P3 de npm-packages), export programático `runUpgradeCLI` con IO/runner inyectables y parseo de flags (`--tag`, `--version`, `--dry-run`, `--yes`, `--help`).
2. **F2 — Manifiesto de compatibilidad:** `compatibility.json` append-only con seed `0.1.0-beta.3`–`beta.5` (node/astro/adaptadores/tiptap según los tags del repo), lectura/validación (M4) y soporte de `notes`/`manualSteps` (M3). Cada release deriva su entrada del root `package.json` en `version-packages` (`scripts/sync-compatibility-manifest.mjs`); la de `beta.6` la genera el versionado de F6.
3. **F3 — Lógica de upgrade:** detección (D1), resolución de target (D2/D3), transformación pura (T1–T5), preflight de Node (S1), diff/confirmación (S2), detección + allowlist de gestor (S3), escritura atómica (S4) y resumen final con próximos pasos (`pnpm dev`, `flexicms migrate:status`, notas del manifiesto).
4. **F4 — Integración en la distribución:** matriz 16 → 17 (`PUBLISHABLE_PACKAGES`, `EXPECTED_COUNT`, build/audit/smokes, Changesets `fixed`), `RELEASING.md`, actualización de `specs/distribution/npm-packages/` (P1/P2/B1/V1/V3/Q1/Q4 a 17) y nota en `packages/create-flexicms-app/AGENTS.md` (el upgrade de proyectos existentes vive en `@flexicms/upgrade`).
5. **F5 — Tests y validación pre-release:** Q1 (unit de la transformación), Q2 (CLI con fixtures), Q3 (upgrade real desde `dist` de apps beta.3, una de ellas con deps/scripts extra del usuario) y gates del monorepo con el paquete incluido.
6. **F6 — Release `0.1.0-beta.6`:** changeset (la entrada `beta.6` del manifiesto la genera `version-packages` en el mismo commit de versionado), publicación por el flujo estándar (workflow Release, tag `v0.1.0-beta.6`), verificación de dist-tags y prueba real `pnpm dlx @flexicms/upgrade@beta` sobre una app beta.3.

## Orden sugerido y dependencias entre fases

- F1 es prerrequisito de F2–F3 (paquete y superficie programática).
- F2 y F3 pueden avanzar juntas (el manifiesto es entrada de la transformación).
- F4 puede prepararse en paralelo pero solo se completa con F3 (el paquete debe existir y pasar gates).
- F5 valida F1–F4 antes de F6; F6 es la única fase que toca el registry npm real.

## Riesgos y mitigaciones

- **Manifiesto desactualizado:** mitigado con I3 (`version-packages` appendea la entrada derivada del root `package.json` en el mismo commit de versionado; si el script fallara, el gate de `validate:packages` bloquea el release sin entrada).
- **Apps muy personalizadas:** transformación conservadora (T1–T3) y diff+confirmación (S2) que hace visible cualquier cambio antes de aplicarlo; los `@astrojs/*` extra solo generan warning.
- **Stack desalineado en apps manuales:** el manifiesto define el stack completo por versión, así que una app manual recibe las mismas versiones coordinadas que una de template.
- **Node antiguo:** abort temprano (D5) sin escrituras parciales.
- **Ruptura del flujo de release existente:** la matriz pasa de 16 a 17 en un solo commit (F4) y todos los gates (`validate:packages`, `smoke:packages`, `smoke:app`, `publish:beta`) se ejecutan antes de publicar; `publish:beta` es idempotente.
- **`dlx` y resolución del registry:** documentar que `pnpm dlx @flexicms/upgrade@beta` resuelve siempre la última beta publicada (y el equivalente con `npx` si procede).

## Notas de verificación

- `pnpm --filter @flexicms/upgrade test` (unit + CLI) y `pnpm --filter @flexicms/upgrade typecheck`.
- `pnpm build:packages`, `pnpm validate:packages`, `pnpm smoke:packages`, `pnpm test:packages` con 17 paquetes.
- Upgrade real: app beta.3 → `pnpm dlx @flexicms/upgrade@beta --yes` → `pnpm install` implícito → `pnpm dev` + `/api/flexicms/health` 200.
- Regresión del monorepo: `pnpm typecheck`, suites, typecheck/build del template.
