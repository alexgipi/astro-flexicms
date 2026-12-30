# Plan Generating Types — FlexiCMS

Análisis de brechas frente al contrato (`spec.md`) y enfoque.

- **Última actualización:** 2026-12-29
- **Estado:** ✅ Implementado (F1–F6, 2026-12-12) + R13 (2026-12-29: `relationTo` tipado contra `CollectionSlug`). Desbloquea Local API L36, common R9 y el `.d.ts` de jobs-queue. Evidencia: `test/typescript/generate-types.unit.spec.ts`, `packages/cli/tests/generate-types.test.ts`, `test/typescript/typed-local-api.check.ts` + `pnpm test:types`, `templates/basic/flexicms-types.ts`.
- **Referencia:** `../../../docs/typescript/generating-types.mdx`
- **Depende de:** `../../local-api/spec.md` (L36), `../../fields/common/spec.md` (R9), `../../plugins/spec.md` (P4.1), `../../jobs-queue/tasks|workflows/` (R10 de `spec.md`)

## Estado actual (implementado, F1–F6)

- **CLI y generación**: `flexicms generate:types` en `@flexicms/cli` corre sin BD sobre la config efectiva (post-plugins) y emite `flexicms-types.ts` con 23 tipos de campo, auth, globals, `interfaceName`, `$ref` externos y `declare module '@flexicms/core/flexi/types'`. Evidencia: `test/typescript/generate-types.unit.spec.ts`, `packages/cli/tests/generate-types.test.ts`, `templates/basic/flexicms-types.ts` (`pnpm test:types`, `pnpm test:cli`).
- **Dependencias cerradas**: Local API L36 (`GeneratedTypes` en la Local API), common R9 (`typescriptSchema`) y el `.d.ts` con `interfaceName` de tasks/workflows (ahora interfaces en el propio `flexicms-types.ts`, decisión D5). Evidencia: `test/typescript/typed-local-api.check.ts`, `test/typescript/fixtures/flexicms-types.ts`.
- **Plugins**: transformadores síncronos `(config) => config` (`packages/core/src/flexi/types.ts`) que pueden añadir colecciones/globals/campos (P4.1); la generación sobre la config efectiva cubre el nivel 1 y el patrón `config.typescript.schema` el nivel 2.
- **Custom components**: strings `"path#Export"` normalizados en `packages/core/src/import-map/normalize.ts`; irrelevantes para esta spec (no se generan tipos de componentes).

## Brechas frente al contrato

| # | Brecha (histórica) | Requisito | Resolución |
|---|--------|-----------|-----------|
| ~~G1~~ | Sin comando `generate:types` ni builder JSON schema | R1/R4 | ✔ F1/F3 — `runGenerateTypesCommand` + builder en `@flexicms/core/typescript` |
| ~~G2~~ | Sin bloque `typescript` en `FlexiCmsConfig` ni validación | R2 | ✔ F1 — `TypeScriptConfig` + `validateTypeScriptConfig` |
| ~~G3~~ | Generación sobre config post-plugins | R3 | ✔ F3/F4 — la CLI corre sobre la config efectiva (D3) |
| ~~G4~~ | `interfaceName` en campos de config | R5 | ✔ F2 — `group`/`array`/`blocks`/`tab` con hoisting y warning de colisión |
| ~~G5~~ | Cableado `GeneratedTypes` ↔ Local API | R7 | ✔ F5 — `declare module '@flexicms/core/flexi/types'` (D1) |
| ~~G6~~ | Patrón plugins → `typescript.schema` | R9 | ✔ F4 — test con plugin inline + user docs |
| ~~G7~~ | Interfaces de tasks/workflows | R10 | ✔ F6 — `SendEmailTask`/`WorkflowNightly` en `flexicms-types.ts` (D5) |
| ~~G8~~ | Sanitización/colisiones y determinismo | R11/R12 | ✔ F2/F3 — unicidad de nombres e idempotencia verificada en `templates/basic` |

## Enfoque

1. **F1 — Contrato:** `TypeScriptConfig` en `FlexiCmsConfig` (`packages/core/src/flexi/types.ts`) + validación en `validateConfig`; builder de JSON schema en `@flexicms/core` (exportable, para reuso desde el CLI) cubriendo primero los campos base.
2. **F2 — Cobertura completa:** los 23 tipos + auth + `_status`/defaults + `interfaceName` (G4: añadir la clave a `group`/`array`/`blocks`/named `tab`) + `localized` (D2).
3. **F3 — CLI:** `flexicms generate:types` (R1) con `declare`/`outputFile` (R7/D1) y corrida real contra `templates/basic`.
4. **F4 — `$ref` externos + patrón plugins:** R6 y R9 nivel 2 con un plugin inline como fixture.
5. **F5 — Cableado y cierre:** `GeneratedTypes` en la Local API (G5), user docs en `docs-flexicms/typescript/`, cierre documental (local-api L36, common R9, `specs/README.md`).
6. **F6 — Jobs:** R10, interfaces de tasks/workflows con `interfaceName`; actualizar specs de jobs-queue.

## Decisiones

- **D1 — Destino del `declare` (cerrada en F5):** `declare module '@flexicms/core/flexi/types'` con `import type { GeneratedTypesConfig as Config }`. La recomendación inicial (`'@flexicms/core'`) se descartó porque el barrel raíz solo re-exporta tipos: aumentarlo crearía un símbolo distinto y la Local API seguiría leyendo la interfaz vacía declarada en `flexi/types.ts`. El módulo declarante es `@flexicms/core/flexi/types`, que además exporta `GeneratedTypesConfig`; documentado en `docs-flexicms/typescript/generating-types.md`.
- **D2 — Forma de `localized` (cerrada en F2):** Payload genera el tipo plano del campo; FlexiCMS persiste el valor como mapa por locale (`test/core/integration/localization-persistence.int.spec.ts` L104–109: `{ es: 'Hola' }`, snapshots y restore). El generador emite por tanto `{ en?: T; es?: T }` (o `Record<string, T>` sin locales configurados) y la desviación queda documentada en las user docs. La Local API sigue resolviendo al locale activo en lectura; `locale: 'all'` devuelve el mapa.
- **D3 — Fuente post-plugins:** la generación siempre corre sobre la config efectiva de `defineConfig` (R3), nunca sobre la config de usuario — es lo que hace el acoplamiento de plugins "gratis".
- **D4 — Generador:** `json-schema-to-typescript` (misma vía que Payload) como dependencia del paquete que aloje el builder; el JSON schema intermedio es también el contrato de los mutadores de R6/R9.
- **D5 — Jobs emiten al mismo fichero:** las interfaces de tasks/workflows (R10) van en `flexicms-types.ts` (no en `.d.ts` separados por task); el "`.d.ts` con `interfaceName`" que jobs-queue dejó pendiente se satisface con su inclusión aquí.

## Riesgos

- El builder JSON schema duplica el conocimiento de tipos de campo que ya vive en `packages/core/src/jobs/schema-types.ts` y en los adapters — mantenerlo alineado con los 23 specs de `fields/` es el coste real; los tests de snapshot por tipo lo controlan.
- D2 puede descubrir que `localized` exige interfaces distintas a Payload; documentar la desviación si es así.
- La unión `id | Doc` de relationships depende del tipo de id del adapter (string en Mongo/memory, numérico posible en PG): el builder debe leerlo de la config/adapter declarado, no asumir `string`.

## Orden sugerido

1. F1 (contrato) → F2 (cobertura) — core puro, sin CLI.
2. F3 (CLI) — ya entregable por sí solo.
3. F4 (plugins/$ref) → F5 (cableado + docs) — cierra las specs dependientes.
4. F6 (jobs) — al final, cierra `jobs-queue/tasks|workflows`.
