# Plan Generating Types — FlexiCMS

Análisis de brechas frente al contrato (`spec.md`) y enfoque.

- **Última actualización:** 2026-12-12
- **Estado:** ✅ Implementado (F1–F6, 2026-12-12). Desbloquea Local API L36, common R9 y el `.d.ts` de jobs-queue. Evidencia: `test/typescript/generate-types.unit.spec.ts`, `packages/cli/tests/generate-types.test.ts`, `test/typescript/typed-local-api.check.ts` + `pnpm test:types`, `templates/basic/flexicms-types.ts`.
- **Referencia:** `../../../docs/typescript/generating-types.mdx`
- **Depende de:** `../../local-api/spec.md` (L36), `../../fields/common/spec.md` (R9), `../../plugins/spec.md` (P4.1), `../../jobs-queue/tasks|workflows/` (R10 de `spec.md`)

## Estado actual

- **No existe generación de tipos**: el CLI (`packages/cli/src/index.ts`) solo expone `migrate*` y `jobs:*`; `packages/cli/src/generate.ts` es generación de *migraciones*, no de tipos. `typescriptSchema` está explícitamente fuera de scope en `../../fields/common/spec.md` (R9) y es brecha transversal en `specs/README.md` L246.
- **Pendientes que esperan esta feature**: Local API L36 (tipos generados), common R9, y el `.d.ts` con `interfaceName` de tasks/workflows — `packages/core/src/jobs/define.ts` L25–27 ya preserva la clave para este generador y `packages/core/src/jobs/schema-types.ts` ya tiene los tipos condicionales compile-time (`FieldValue`/`FieldsToTS`) como referencia de mapeo campo→TS.
- **Plugins**: transformadores síncronos `(config) => config` (`packages/core/src/flexi/types.ts` L1351–1358) que pueden añadir colecciones/globals/campos (P4.1). No hace falta infraestructura nueva para R9: la generación sobre la config efectiva cubre el nivel 1, y el nivel 2 es un plugin inyectando en `typescript.schema` al transformar.
- **Custom components**: strings `"path#Export"` normalizados en `packages/core/src/import-map/normalize.ts`; irrelevantes para esta spec (no se generan tipos de componentes).

## Brechas frente al contrato

| # | Brecha | Requisito | Prioridad |
|---|--------|-----------|-----------|
| G1 | No existe comando `generate:types` ni builder JSON schema | R1/R4 | Alta |
| G2 | Sin bloque `typescript` en `FlexiCmsConfig` ni validación | R2 | Alta |
| G3 | La generación debe correr sobre config post-plugins (hoy no hay consumidor de la config efectiva fuera del runtime) | R3 | Alta |
| G4 | `interfaceName` no existe en campos de config (solo en `TaskConfig`/`WorkflowConfig`) | R5 | Media |
| G5 | Sin cableado `GeneratedTypes` ↔ Local API (no hay `declare` target) | R7 | Alta |
| G6 | Patrón plugins → `typescript.schema` no documentado ni testeado | R9 | Media |
| G7 | Interfaces de tasks/workflows no se generan (pendiente jobs-queue) | R10 | Media |
| G8 | Sanitización/colisiones y determinismo del output sin definir | R11/R12 | Media |

## Enfoque

1. **F1 — Contrato:** `TypeScriptConfig` en `FlexiCmsConfig` (`packages/core/src/flexi/types.ts`) + validación en `validateConfig`; builder de JSON schema en `@flexicms/core` (exportable, para reuso desde el CLI) cubriendo primero los campos base.
2. **F2 — Cobertura completa:** los 23 tipos + auth + `_status`/defaults + `interfaceName` (G4: añadir la clave a `group`/`array`/`blocks`/named `tab`) + `localized` (D2).
3. **F3 — CLI:** `flexicms generate:types` (R1) con `declare`/`outputFile` (R7/D1) y corrida real contra `templates/basic`.
4. **F4 — `$ref` externos + patrón plugins:** R6 y R9 nivel 2 con `plugin-messages` como fixture.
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
