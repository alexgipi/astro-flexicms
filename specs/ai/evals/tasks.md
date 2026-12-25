# Tasks Evals del asistente AI — harness de evaluación e iteración

Checklist de ejecución. Ver `plan.md` para brechas/enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-12-25
- **Estado:** ✅ Implementada y verificada (Fases 1–6 + cierre 2026-12-25): harness determinista (19 pass + 1 skip) + live con golden flows de producto (`pnpm eval:ai` 15/15 memory y 15/15 PostgreSQL real opt-in con `EVAL_DATABASE_URL`), QA navegador en 4 sesiones con evidencia (sesión 4: golden flows completos + F3 selectividad en vista ajena) y meta-tests con paridad core/template (8/8); protocolo de iteración con baseline y loop a/b/c aplicado.

## Fase 0 — Contrato

- [x] Crear `specs/ai/evals/spec.md` con requisitos R1–R5, decisiones (dos niveles, sin LLM-judge, protocolo de iteración) y fuera de alcance.
- [x] Crear `plan.md` y `tasks.md` con brechas G1–G5 y fases.
- [x] Registrar la spec en la tabla de `specs/README.md` (área `ai`).

## Fase 1 — Infra determinista con modelo mock (R1, R5)

- [x] Cargar la skill `ai-sdk` y auditar `ai/test`/`MockLanguageModel` (contrastar con `migrate-ai-sdk-v6-to-v7` ante discrepancias) antes de implementar. *Evidencia: mock `MockLanguageModelV4` de `ai/test` 7.1.16 (`test/ai/evals/harness/mock-model.ts`), stream UI reensamblado con `readUIMessageStream` del propio SDK (audited contra `node_modules/ai/docs/04-ai-sdk-ui/50-stream-protocol.mdx`).*
- [x] Definir la forma de escenario declarativo (turnos + secuencia esperada de tool-calls con inputs/outputs + asserts) y el helper `defineScenario`. *Evidencia: `test/ai/evals/harness/types.ts` (`defineScenario` con validación de forma).*
- [x] Montar la suite `test/ai/evals/` con adapter memory fixture + seeds idempotentes vía Local API. *Evidencia: `harness/fixture.ts` (instancia efímera con `MemoryDatabase`, usuario fixture, `seedDoc`/`seedBaseCatalog` find-before-create) y `deterministic.unit.spec.ts` en el proyecto `unit` de la suite central.*
- [x] Escenarios mínimos deterministas de `agent-flows` — con las tools existentes donde las nuevas aún no existan, y actualizados al cerrar cada fase de `agent-flows`. *Evidencia: 3 escenarios en verde hoy (`read-propose-candidates`, `create-post-with-approval`, `update-and-deny-delete`) + 8 pendientes que se activan solos vía probes (`harness/capabilities.ts`): `validate-asks-first`, `describe-joins-and-scope`, `find-or-create-{hit,miss,multiple}`, `create-many-rollback`, `update-many-delete-many`, `changed-signal-emitted`.*
- [x] Meta-tests: smoke del runner determinista e idempotencia de seeds (dos corridas sin drift). *Evidencia: `harness.meta.unit.spec.ts` (6/6 al cerrar Fase 6: smoke, drift 0 con `seedBaseCatalog`×2, skip sin env, modelo, registro y paridad core/template).*

## Fase 2 — Live evals con modelo real (R2, R5)

- [x] Cargar la skill `ai-sdk` y auditar las capacidades v7 aplicables antes de implementar. *Evidencia: aprobaciones vía el ciclo nativo `tool-approval-request`/`approval-responded` del UI message stream (sin protocolo custom), verificado con probe del protocolo wire.*
- [x] Runner `pnpm eval:ai`: suites live in-process (vitest, sin dev server) con instancia FlexiCMS adapter memory + modelo real del asistente servido por Vercel AI Gateway (`deepseek/deepseek-v4.1-flash-1214` por defecto, `AI_GATEWAY_MODEL` opcional); skip sin `AI_GATEWAY_API_KEY`. *Evidencia: script raíz `eval:ai`, proyecto `eval` en `test/vitest.config.ts` con setup de env (`vitest.eval.setup.ts`), `live/live.eval.spec.ts` con `describe.skipIf`, `harness/live-runner.ts` (`gateway()`), meta-tests de skip y modelo en `harness.meta.unit.spec.ts`.*
- [x] Seed idempotente y restauración post-escenario (instancia efímera por escenario). *Evidencia: `runLiveScenario` crea fixture fresco por escenario; meta-test de idempotencia.*
- [x] Asserts de estado final vía Local API con usuario fixture. *Evidencia: `assertState` de cada escenario corre contra la misma instancia que escribieron las tools.*
- [x] Rúbrica conversacional semiautomática: checks documentados por escenario evaluados sobre el transcript (sin LLM-judge en V1). *Evidencia: `harness/rubric.ts` + `rubric` por escenario; resultados en los transcripts.*
- [x] Transcripts completos (mensajes, tool-calls input/output, aprobaciones) en `test/ai/evals/transcripts/` (añadir a `.gitignore`) y resumen pass/fail por escenario. *Evidencia: `harness/transcripts.ts` (`<fecha>--<escenario>/transcript.json` + `last-run.json`), `.gitignore` actualizado.*

## Fase 3 — QA navegador reproducible (R3)

- [x] Escribir `specs/ai/evals/qa-checklist.md` con los flujos manuales: aprobaciones legibles (tabla por doc en batches), widgets por defecto, refresco del formulario sin reload, dirty protegido, dirty guard de navegación. *Evidencia: checklist con 6 flujos (F1–F6) y marca ⏸ en los pasos que dependen de agent-flows.*
- [x] Documentar el procedimiento con la extensión de navegador del harness (login Admin → chat → pasos → capturas) para cualquier agente QA o humano. *Evidencia: sección "Procedimiento reproducible" del checklist (dev server en background, login, capturas junto a transcripts, entrada en qa-log).*
- [x] Ejecutar la primera sesión de QA con evidencia capturada y referenciada. *Evidencia: qa-log 2026-12-24 "Primera sesión de QA navegador" (F1 parcial + hallazgo QA1) y sesiones 2 y 3 posteriores que cierran F1(denegación/batch), F2(widgets), F3/F4 clean, F5 guards y F6 golden flows con capturas en `test/ai/evals/transcripts/` (última: `2026-12-24-2158--qa-browser-product-flows/`).*

## Fase 4 — Protocolo de iteración y baseline (R4)

- [x] Crear `specs/ai/evals/qa-log.md` con el formato de entrada datada (fecha, escenario, fallo, hipótesis, cambio a/b/c, resultado del re-run). *Evidencia: cabecera del qa-log con el loop a/b/c y guardrails de enmienda de `AGENTS.md`.*
- [x] Registrar la **baseline de fallos actuales** (con `agent-flows` aún sin implementar): correr los escenarios live/navegador y documentar los fallos observados con transcripts. *Evidencia: qa-log 2026-12-24 — B1 (8 escenarios deterministas pendientes), B2 (categories-ancestors-baseline FAIL: asigna solo la hoja, transcript `2026-12-24-054138--categories-ancestors-baseline`), B3 (product-variants-baseline PASS con matiz: flujo parcial pre-sembrado).*
- [x] Aplicar el loop a/b/c en al menos un hallazgo de la baseline como validación del protocolo. *Evidencia: qa-log B2 — experimento (a) con instructions del principio (c) de agent-flows R5; el fix real pertenece a agent-flows F1/F5 (la recipe de `ai-product-flows` R3 lo cierra de forma determinista).*
- [x] Verificar que las `tasks.md` de `agent-flows` y `ecommerce/ai-product-flows` referencian este protocolo en sus fases de iteración. *Evidencia: agent-flows Fase 6 ("Re-run de evals/QA navegador (protocolo de specs/ai/evals)") y ai-product-flows Fase 6 (loop a/b/c con qa-log).*

## Fase 5 — Golden flows de producto (R2.2, R2.3; depende de `specs/ecommerce/ai-product-flows/`)

- [x] Cargar la skill `ai-sdk` y auditar capacidades v7 aplicables antes de implementar. *Evidencia: harness con `MockLanguageModelV4` + ciclo de aprobación nativo `tool-approval-request`/`approval-responded`; `fixture: 'template'`, `tools` por escenario y probes de tools de proyecto en `capabilities.ts` (sin protocolos custom).*
- [x] Implementar los golden flows junto al resto de suites del template (patrón `test:product-variations`): "crear producto con variantes" (flujo completo del guion), "añadir opción a un tipo existente", "asignar categorías con ancestros", "eliminar variante sin existencias". *Evidencia: `test/ai/evals/scenarios/product-golden.scenario.ts` (`fixture: 'template'`, `tools: productTools`, `TEMPLATE_ASSISTANT_INSTRUCTIONS`); los 4 en PASS en `pnpm eval:ai` live 15/15.*
- [x] Asserts de estado final por Local API (combinaciones exactas, sin duplicados `combinationKey`, categorías hoja+ancestros). *Evidencia: `assertState` de los 4 golden scenarios (3 variantes con opciones exactas S/M/L, `combinationKey` único, draft sin sku, inventario 10, tipo sin duplicar, categorías hoja+ancestros, variante S borrada/XL nunca existió).*
- [x] Rúbrica conversacional por golden flow (preguntó antes de crear, propuso candidatos, confirmó antes de borrar, distinguió "sin existencias" de "nunca existió"). *Evidencia: `rubric` por escenario (`neverWritesWithoutApproval`, uso de recipes `ensureVariantType`/`generateProductVariants`/`setProductCategories`, `content_delete`, mención XL); resultados evaluados en live y registrados en transcripts/qa-log.*

## Fase 6 — Cierre y documentación (R5)

- [x] Meta-tests finales del harness (smoke, idempotencia, skip sin env, paridad core/template). *Evidencia: `test/ai/evals/harness.meta.unit.spec.ts` 6/6 — paridad `fixture: 'template'` con colecciones/hooks canónicos + golden flows con `tools: productTools` y guion del template + core scenarios sin fixture.*
- [x] Documentar el harness en `docs-flexicms/ai/` (evals): niveles, cómo escribir un escenario, cómo correr QA navegador y el protocolo de iteración. *Evidencia: `docs-flexicms/ai/evals.md` actualizado (golden flows/fixture/tools) + `docs-flexicms/ai/product-flows.md`.*
- [x] Suites, typechecks y build en verde; re-run completo de evals. *Evidencia: `pnpm eval:ai` live **15/15** (`last-run.json`), unit determinista 17 pass + 1 skip, `harness.meta.unit.spec.ts` 6/6, `@flexicms/ai` 70/70, `@flexicms/ai-ui` 19/19, `plugin-ai` 17/17, `pnpm --dir templates/basic typecheck` y `build`; typechecks core/astro en verde por los cambios de esta área.*
- [x] Actualizar en el mismo commit `spec.md` (DoD), `plan.md`/`tasks.md` (Estado) y la tabla de `specs/README.md`.

## Cierre 2026-12-25 — QA sesión 4 (golden flows + F3) y live PostgreSQL real

- [x] Ejecutar en navegador los golden flows que solo estaban live: crear producto con variantes desde cero, añadir opción a Talla y eliminar variante S sin existencias (XL nunca existió). *Evidencia: `qa-log.md` 2026-12-25 y capturas `test/ai/evals/transcripts/2026-12-25-1102--qa-browser-ai-golden-f3/` (`g1-*`, `g2-*`, `g3b-*`); estado DB verificado (3 variantes → M/L inventario 10; XXL en Talla; tipo sin duplicar).*
- [x] Verificar en navegador la selectividad F3 en vista ajena y cerrar el check del checklist. *Evidencia: `qa-log.md` 2026-12-25 F3 (Post dirty `QA F3 dirty` preservado, marker `window.__qaMarker` superviviente, sin toast) y `qa-checklist.md` F3 marcado; capturas `f3-01/02/03`.*
- [x] Cerrar hallazgo de borrado en navegador: habilitar `contentTools.delete: true` en el template y protegerlo con meta-test de paridad. *Evidencia: `templates/basic/flexicms.config.ts`, `docs-flexicms/ai/product-flows.md`, `test/ai/evals/harness.meta.unit.spec.ts` (paridad delete true), re-run focal navegador `content_delete` aprobado (`g3b-a1-content_delete.png`) y `g3a-no-delete-tool-failed.png` como evidencia del hallazgo.*
- [x] Añadir backend PostgreSQL real opt-in al harness de evals (`EVAL_DATABASE_URL`): base desechable por escenario, `dispose()` en runners/probes, pool suficiente para batches concurrentes y `database` en `last-run.json`. *Evidencia: `test/ai/evals/harness/{fixture,live-runner,runner,capabilities,transcripts}.ts`, `live/live.eval.spec.ts`, meta-test de backend; `pnpm eval:ai` con `EVAL_DATABASE_URL` **15/15** (`last-run.json` `database: "postgres"`).*
- [x] Corregir los bugs reales descubiertos por la corrida PG: visibilidad transaccional de lecturas/validaciones/hooks anidados y paridad del `update` parcial en `content_validate`. *Evidencia: `packages/core/src/local-api/operations.ts` (`operationDb`, `transactionID` en req de hooks), `packages/core/src/commerce/product-variations.ts` (req en consultas), `packages/ai/src/server/content-tools.ts` (preflight update parcial), tests `test/core/unit/transactions-window.unit.spec.ts`, `test/transactions/transactions.int.spec.ts`, `packages/ai/tests/content-tools.test.ts`; docs `docs-flexicms/ai/{agent-flows,evals}.md`.*
- [x] Actualizar en el mismo commit `spec.md` (DoD), `plan.md`/`tasks.md` (Estado) y `specs/README.md`; meta-tests 8/8 y deterministas 19 pass + 1 skip. *Evidencia: este commit.*
