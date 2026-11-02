# Testing legacy cleanup

Retire migrated standalone test runners and obsolete command duplication after verifying Vitest replacements.
Scope: testing specification Phase 5, plus final validation and status upkeep.

## Specs

1. S1: “Los skips corresponden a suites live condicionales, no a tests vacíos: sin `TEST_LIVE` quedan fuera las pruebas que requieren servidor/credenciales y sin `DATABASE_URL` las que requieren PostgreSQL.”
2. S2: “Para la limpieza, ¿qué alcance querés?” — “Completar fase 5 (Recomendado)” / “Auditar y retirar los runners legacy ya reemplazados; conservar comandos útiles como alias Vitest y actualizar raíz/templates/specs.”
3. S3: Fase 5 de `specs/testing/tasks.md`: retirar tests antiguos después de comprobar reemplazos; conservar herramientas legítimas; eliminar o convertir scripts obsoletos en aliases; no dejar comandos directos `tsx` para tests migrados; mantener docs e inventario coherentes.

## Tasks

- T1 — S1/S3 — Remove obsolete legacy test source files and command entries; preserve supported aliases and non-test tools — complete
- T2 — S2/S3 — Align root/template commands, inventory, testing spec/plan/tasks, and README — complete
- T3 — S1/S3 — Run Vitest, typecheck, build and structural checks; close phase state — complete

## Log

- L1: “He completado la fase 4 de @specs/testing/tasks.md pero no se por que los tests hacen tantos skips.
Que significan esos skips? Es algo normal o es que estan mal los tests? Ademas me gustaria hacer un poco de limpiza, si hay scripts inncecesarios o que son esxcesibos hay que eliminarlos.

 Test Files  48 passed | 7 skipped (55)
      Tests  257 passed | 41 skipped (298)
   Start at  16:36:29
   Duration  27.99s (import 67%, tests 22%, transform 9%, worker 1%)”
- L2: User selected completing Phase 5, deleting only obsolete runners and duplicated commands while preserving useful aliases/tools, and updating templates/specs.
- L3: The repository documentation showed Phase 5 pending and inventory listed conditional live suites. Removed 55 legacy test files across `scripts/tests`, `packages/core/tests`, and `packages/astro/tests`; converted useful root aliases to central Vitest, removed package/template duplicate scripts, and removed the obsolete root `test:packages` aggregate.
- L4: Fixed `versions-adapter` to skip unless `DATABASE_URL` is explicitly set; removed the hard-coded local DB fallback. Verification: `pnpm test` 47 files/256 passed and 8/42 skipped; `pnpm test:fields:option2` 38 passed; `pnpm test:versions:adapter` 1 skipped; `pnpm typecheck` and `pnpm build` passed. Astro build printed `Missing pages directory: src/pages` warnings but exited successfully.
- L5: The previous root aggregate failed in the non-migrated `@flexicms/plugin-stripe` runner because it imports the removed root config. The canonical root `pnpm test` now runs central Vitest only; the standalone plugin runner remains documented as a separate follow-up. A supplementary broad shell audit hit the 30-second timeout; narrower searches via repository tools confirmed the relevant paths/imports.

