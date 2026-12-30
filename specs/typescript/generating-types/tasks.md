# Tasks Generating Types — FlexiCMS

Checklist de ejecución. Ver `plan.md` para el enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-12-29
- **Estado:** ✅ Fases 1–6 completadas (2026-12-12) + R13 (2026-12-29). `pnpm test:types` 12/12 + tsc aislado; `pnpm test:cli` 45/45; corrida real idempotente en `templates/basic`.

## Fase 1 — Contrato y validación

- [x] `TypeScriptConfig` (`declare`/`outputFile`/`schema`) en `FlexiCmsConfig` (`packages/core/src/flexi/types.ts`), aceptado por `defineConfig`.
- [x] Validación en `validateConfig`: `declare` booleano, `outputFile` string de ruta, `schema` array de funciones (`validateTypeScriptConfig` en `config-helpers.ts`; tests en `test/typescript/generate-types.unit.spec.ts`).
- [x] Builder de JSON schema en `@flexicms/core` (exportable desde `packages/core/src/typescript/index.ts`, entry `./typescript`): collections → `definitions`, campos base, `id`/timestamps/`_status` (con Drafts).
- [x] Tests de validación y del builder base (`test/typescript/generate-types.unit.spec.ts`).

## Fase 2 — Cobertura completa de campos

- [x] `group`/`array`/`blocks`/`tabs` (anidados arbitrarios), `relationship` (unión `id | Doc`, `hasMany`), `join`, `upload`, `richText`/`blocks` → forma correcta (builder en `src/typescript/schema.ts`; snapshot `test/typescript/fixtures/flexicms-types.ts`).
- [x] Colecciones auth: campos de auth en la interfaz (`resolveAuthFields`; `Users` en el fixture con `email`/`username`/`password`/`loginAttempts`/`lockUntil`).
- [x] `interfaceName?: string` en `group`/`array`/`blocks`/`block`/named `tab` (G4) + hoisting top-level + warning de colisión (R5; test `UserProfile`/`UserProfile2`).
- [x] `localized` con la forma decidida en D2 (mapa por locale, evidencia `test/core/integration/localization-persistence.int.spec.ts`; desviación documentada en user docs).
- [x] Globals (R8: `Settings`) y sanitización/unicidad de nombres (R11).
- [x] Tests de snapshot por tipo de campo + idempotencia del output (R12: dos corridas → diff vacío; también verificado en `templates/basic` por hash).

## Fase 3 — CLI

- [x] Comando `flexicms generate:types` en `@flexicms/cli` (carga de config existente, sin conexión a BD) con `declare` (D1 fijado: `@flexicms/core/flexi/types`) y `outputFile` (`runGenerateTypesCommand`, flags `--output`/`--no-declare`).
- [x] Corrida real contra `templates/basic`; fichero commiteable/diff-able (`templates/basic/flexicms-types.ts`, `pnpm --dir templates/basic typecheck` limpio).
- [x] Fijar D1 (destino del `declare module`) y documentarlo en `plan.md`.
- [x] Tests del comando en `packages/cli/tests/generate-types.test.ts` (args, error sin config, output esperado, sin acceso a adapter).

## Fase 4 — `$ref` externos y patrón plugins

- [x] `$ref` a ficheros JSON schema externos resueltos desde `process.cwd()` (R6), con test (`resolveExternalRefs`, fixture `schemas/external.json` en tmpdir).
- [x] Test: colección añadida por un plugin aparece en los tipos (R9 nivel 1 — plugin inline en `test/typescript/generate-types.unit.spec.ts`).
- [x] Test + user doc del patrón nivel 2: plugin inyecta mutadores en `config.typescript.schema` para tipos no-colección (R9; `unreachableDefinitions: true`).

## Fase 5 — Cableado Local API y cierre documental

- [x] `declare module` + `GeneratedTypes extends Config` cableando el tipado de la Local API (R7); aserciones `@ts-expect-error` verificadas por `test/typescript/typed-local-api.check.ts` (`pnpm test:types` incluye `tsc -p test/typescript/tsconfig.json`).
- [x] R13 (2026-12-29): `CollectionSlug` en `packages/core/src/flexi/types.ts` restringe `relationTo` de relationship/upload; aserciones compile-time en `test/typescript/typed-local-api.check.ts` (error real con `'caca'` demostrado en el template y corregido después; fixture `templates/basic/flexicms-types.ts` regenerado, segunda corrida byte-idéntica).
- [x] `declare: false` produce fichero portable sin statement (test en `generate-types.unit.spec.ts`).
- [x] User docs en `docs-flexicms/typescript/generating-types.md` (nomenclatura FlexiCMS, patrón plugins incluido) + enlace en `docs-flexicms/README.md`.
- [x] Cierre en el mismo commit: `../../local-api/` (L36), `../../fields/common/` (R9), `specs/README.md` (área `typescript` + retirar brecha transversal).

## Fase 6 — Interfaces de tasks/workflows (jobs)

- [x] Interfaces derivadas de `inputSchema`/`outputSchema` con `interfaceName` (default `Task`/`Workflow` + slug capitalizado) incluidas en `flexicms-types.ts` (R10, decisión D5).
- [x] Actualizar `../../jobs-queue/tasks/` y `../../jobs-queue/workflows/` (pendiente `.d.ts` cerrado) + `specs/README.md`.
- [x] Tests: task con schema tipado genera la interfaz (`SendEmailTask`, `SendEmailTaskOutput`); default naming sin `interfaceName` (`WorkflowNightly`).

## Notas de verificación

- `pnpm test:types` (12 tests + `tsc -p test/typescript/tsconfig.json`; suite de generación en `flexicms-test-suite` estilo consumer).
- `pnpm --filter @flexicms/cli test` (45), `pnpm --dir templates/basic typecheck` (limpio).
- `pnpm typecheck` raíz: 43 errores preexistentes (50 antes de este cambio, ninguno en archivos de esta spec) — la comprobación nueva corre aislada para no heredar ese ruido.
- Corrida manual: `pnpm --dir templates/basic exec tsx ../../packages/cli/src/cli.ts generate:types` → `flexicms-types.ts` commiteable; segunda corrida sin diff.
- Cross-refs actualizados: `../../local-api/`, `../../fields/common/`, `../../jobs-queue/tasks|workflows/`, `specs/README.md`, `docs-flexicms/README.md`.
