# Spec Generating Types — FlexiCMS

- **Referencia:** `docs/typescript/generating-types.mdx` (Payload como inspiración, nomenclatura FlexiCMS); `docs/typescript/overview.mdx`.
- **Ámbito:** Generación de interfaces TypeScript desde la config de FlexiCMS (`flexicms generate:types`): colecciones (incluidas auth), globals, `interfaceName` en campos estructurales, `$ref` externos, cableado `GeneratedTypes` a la Local API, acoplamiento de plugins y cierre del `.d.ts` de tasks/workflows (pendiente de `jobs-queue/`).
- **Última actualización:** 2026-12-29
- **Estado:** ✅ Fases 1–6 completadas e implementadas (2026-12-12) + R13 (2026-12-29): `relationTo` de `relationship`/`upload` tipado con `CollectionSlug` derivado de `GeneratedTypes` (error compile-time en slugs inexistentes). Desbloquea `../../local-api/` (L36), `../../fields/common/` (R9) y el `.d.ts` con `interfaceName` de `../../jobs-queue/tasks|workflows/`. Evidencia: `test/typescript/generate-types.unit.spec.ts` (12), `packages/cli/tests/generate-types.test.ts` (4), `test/typescript/typed-local-api.check.ts` verificado por `pnpm test:types` (tsc incluido), corrida real y idempotente en `templates/basic/flexicms-types.ts`, y user docs en `docs-flexicms/typescript/generating-types.md`.
- **Depende de:** `../../local-api/spec.md` (L36, consumo de `GeneratedTypes`), `../../fields/common/spec.md` (R9 fuera de scope → se trae aquí), `../../plugins/spec.md` (P4.1, plugins transforman la config), `../../jobs-queue/tasks/` + `../../jobs-queue/workflows/` (R9 `.d.ts`), `packages/cli/src/index.ts` (carga de config, L152–170).
- **Nomenclatura:** CLI `flexicms generate:types`; fichero por defecto `flexicms-types.ts`; instancia siempre `flexicms` (nunca `payload`).

## Requisitos

### Comando y config

- **R1 — CLI:** `flexicms generate:types` en `@flexicms/cli`, reutilizando la carga de config existente (`CONFIG_FILES`: `flexicms.config.ts|.js` desde cwd, `packages/cli/src/index.ts`). **No requiere conexión a BD**: la generación es pura desde la config (sin `ensureSchema`, sin adapter live).
- **R2 — Config:** bloque `typescript` en `defineConfig`, validado como el resto de opciones:
  ```ts
  typescript?: {
    declare?: boolean            // default true
    outputFile?: string          // default: path.resolve(cwd, './flexicms-types.ts')
    schema?: Array<({ jsonSchema }) => jsonSchema>  // mutadores (R6/R8)
  }
  ```
- **R3 — Fuente post-plugins:** la generación corre sobre la **config efectiva tras el pipeline de plugins** (`defineConfig`), no sobre la config de usuario. Consecuencia directa: las colecciones/globals/campos añadidos por un plugin (P4.1) salen tipados sin mecanismo extra.

### Contenido generado

- **R4 — Cobertura de campos:** builder JSON schema → interfaces (vía `json-schema-to-typescript`) cubriendo los 23 tipos de campo de `../../fields/`, incluyendo: `group`/`array`/`blocks`/`tabs` (anidados arbitrarios), `relationship` como unión `id | Doc` (con `hasMany` → array), `join`, `upload`, `point`, `localized` (forma según D2 de `plan.md`), `select`/`radio` como union literal cuando aplica, `json`/`richText`/`code` → `unknown`/`string`. Colecciones auth incluyen sus campos de auth; toda colección incluye `id`, `createdAt`/`updatedAt` y `_status` cuando Drafts está activo.
- **R5 — `interfaceName`:** hoisting a interfaz top-level reutilizable en `group`, `array`, `blocks` y named `tab` (nueva clave opcional en esos campos de config), con la misma semántica que Payload. Warning (no error) ante colisiones de nombre.
- **R6 — `$ref` externos:** los mutadores de `typescript.schema` pueden referenciar ficheros JSON schema externos (`$ref: './schemas/x.json'`), resueltos relativos a `process.cwd()`.
- **R7 — `declare`:** con `declare: true` (default) el fichero generado incluye el statement de módulo que habilita la inferencia en la Local API (`GeneratedTypes extends Config`). Destino del `declare module`: decisión D1 de `plan.md`. Con `declare: false`, el fichero es portable a repos sin FlexiCMS instalado y el usuario añade el `declare` a mano.
- **R8 — Globals:** los globals generan una interfaz cada uno (mismos campos que R4), incluidos los añadidos por plugins.

### Acoplamiento de plugins

- **R9 — Dos niveles, sin infraestructura nueva:**
  1. Colecciones/campos añadidos por un plugin → tipados gratis por R3.
  2. Tipos propios no-colección (p.ej. tipos de sync de Stripe) → el plugin inyecta sus propios mutadores en `config.typescript.schema` al transformar la config. Patrón documentado en user docs y testeado en `test/typescript/generate-types.unit.spec.ts` con un plugin inline.

### Jobs y cierre

- **R10 — Interfaces de tasks/workflows:** el fichero de tipos incluye interfaces derivadas de `inputSchema`/`outputSchema` de tasks y workflows, nombradas con `interfaceName` (default: `Task`/`Workflow` + slug capitalizado). Cierra el pendiente `.d.ts` de `../../jobs-queue/tasks/` (F2) y `../../jobs-queue/workflows/` — la clave ya se preserva en `defineTask`/`defineWorkflow` (`packages/core/src/jobs/define.ts` L25–27).

### Calidad del output

- **R11 — Naming:** sanitización slug → PascalCase para nombres de interfaz y unicidad garantizada; colisión no resoluble → warning explícito en la generación (R5).
- **R12 — Determinismo:** el output es idempotente (misma config → fichero byte-idéntico, sin timestamps ni rutas absolutas embebidas) para que sea diff-able y commiteable.
- **R13 — Slugs tipados en `relationTo`:** con `GeneratedTypes` aumentado por `flexicms-types.ts`, `relationship.relationTo` y `upload.relationTo` se restringen a `CollectionSlug | CollectionSlug[]`; un slug inexistente produce error de compilación en la propia definición del campo. Sin tipos generados degradan a `string | string[]`.

## Definition of Done

- [x] R1: `flexicms generate:types` operativo contra `templates/basic` sin BD — `packages/cli/src/index.ts` (`runGenerateTypesCommand`, sin `resolveContext`), corrida real `templates/basic/flexicms-types.ts` (298 líneas) y tests en `packages/cli/tests/generate-types.test.ts` (adapter que lanza si se toca; 4/4).
- [x] R2: bloque `typescript` en `packages/core/src/flexi/types.ts` + validación en `packages/core/src/flexi/config-helpers.ts` (`validateTypeScriptConfig`); tests en `test/typescript/generate-types.unit.spec.ts` (bloque válido e inválido).
- [x] R3: config efectiva post-plugins — mismo test R9 nivel 1 (colección añadida por un plugin inline aparece vía `defineConfig`).
- [x] R4: builder en `packages/core/src/typescript/schema.ts` cubre los 23 tipos + auth + `_status`/defaults + `localized` (D2: mapa por locale, verificado contra `test/core/integration/localization-persistence.int.spec.ts`); tests de contenido en `generate-types.unit.spec.ts` y snapshot contra `test/typescript/fixtures/flexicms-types.ts`.
- [x] R5: `interfaceName` en `group`/`array`/`blocks`/`block`/named `tab` + hoisting y warning de colisión (`SharedMeta`, `SideTab`, test de `UserProfile`/`UserProfile2`).
- [x] R6: `$ref` externo resuelto desde `cwd` e inlined sin rutas absolutas — test en `generate-types.unit.spec.ts` (`schemas/external.json` en tmpdir).
- [x] R7: `declare: true|false` con tests; D1 fijado en `plan.md` (`declare module '@flexicms/core/flexi/types'`, no el barrel raíz); Local API tipada vía overloads de `GeneratedTypes` en `packages/core/src/local-api/types.ts`, verificado por `test/typescript/typed-local-api.check.ts` con `tsc -p test/typescript/tsconfig.json` dentro de `pnpm test:types` (12/12 + tsc limpio).
- [x] R8: interfaces de globals (`Settings`) en el fixture y test de contenido.
- [x] R9: nivel 1 (plugin inline en `test/typescript/generate-types.unit.spec.ts`) y nivel 2 (mutador inyectado en `typescript.schema`, definición no referenciada emitida con `unreachableDefinitions`) testeados y documentados en `docs-flexicms/typescript/generating-types.md`.
- [x] R10: `SendEmailTask`/`SendEmailTaskOutput`/`WorkflowNightly` generadas desde `inputSchema`/`outputSchema` con `interfaceName` y default naming; specs de `jobs-queue/tasks|workflows/` actualizadas (pendiente `.d.ts` cerrado).
- [x] R11/R12: PascalCase + colisiones con test; dos corridas byte-idénticas y diff vacío contra el fixture commiteado (también verificado en `templates/basic`, hash idéntico tras regenerar).
- [x] R13: `relationTo` de `relationship`/`upload` restringido a `CollectionSlug | CollectionSlug[]` cuando `GeneratedTypes` está aumentado; aserciones `@ts-expect-error` en `test/typescript/typed-local-api.check.ts` (el error compile-time se demostró con un slug inexistente temporal en `templates/basic/src/collections/pages.ts`, corregido después a `['posts', 'pages']`; `pnpm --dir templates/basic typecheck` limpio y fixture `flexicms-types.ts` regenerado e idempotente).
- [x] User docs publicadas en `docs-flexicms/typescript/generating-types.md` + enlace desde `docs-flexicms/README.md`.
- [x] Cierre documental: `specs/README.md`, `../../local-api/` (L36), `../../fields/common/` (R9) y `../../jobs-queue/tasks|workflows/`.
- [x] `pnpm test:types` (12 + tsc) y `pnpm test:cli` (45) en verde. `pnpm typecheck` mantiene los 43 errores **preexistentes** del árbol de trabajo (50 antes de este cambio; ninguno en archivos tocados por esta spec); la verificación nueva corre aislada en `test/typescript/tsconfig.json` y en `templates/basic` (`pnpm --dir templates/basic typecheck`, limpio).

## Fuera de alcance

- **ts-plugin** (validación IDE de paths de componentes): spec propia `../ts-plugin/`, diferida.
- **GraphQL**: citado como fuera de scope en todas las specs.
- Tipado de REST responses (la unión `GeneratedTypes` cablea la Local API; el HTTP client queda para consumo externo).
