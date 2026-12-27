# Tasks AI product flows — recipes de variantes y categorías (app-level)

Checklist de ejecución. Ver `plan.md` para brechas/enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-12-26
- **Estado:** ✅ Implementada y verificada (Fases 0–7 + QA sesión 4 + follow-up 2026-12-26): recipes app-level en `templates/basic/src/ai/tools/` (`ensureVariantType`, `generateProductVariants`, `setProductCategories`) con `defineFlexiTool` + `runBatchWrite`, D1 opción 2, guion en instructions, widget de tabla, `contentTools.delete: true`, contract tests, golden flows live 15/15 (memory y PostgreSQL real), QA navegador de los 4 golden flows, resumen legible de aprobación de las recipes y refresco en sitio en vistas propias (`agent-flows` R4.3).

## Fase 0 — Contrato

- [x] Crear `specs/ecommerce/ai-product-flows/spec.md` con requisitos R1–R5, decisiones (app-level, D1 pendiente, `title` nunca enviado) y fuera de alcance.
- [x] Crear `plan.md` y `tasks.md` con brechas G1–G5, dependencia de `agent-flows` y fases.
- [x] Registrar la spec en la tabla de `specs/README.md` (área `ecommerce`).

## Fase 1 — Decisiones previas y dependencias

- [x] Cargar la skill `ai-sdk` y auditar las capacidades del SDK v7 aplicables (contrastar con `migrate-ai-sdk-v6-to-v7` ante discrepancias). *Evidencia: `defineFlexiTool`/`needsApproval` y `toModelOutput` nativos + `runBatchWrite` de `@flexicms/ai/server`; sin protocolos custom.*
- [x] Verificar que `specs/ai/agent-flows/` está cerrado (helper `runBatchWrite` R6.6 y señal `changedCollections` disponibles); si no, ejecutar antes esa spec. *Evidencia: Fases 1–5 de `agent-flows` cerradas; `runBatchWrite` importado en las tres recipes.*
- [x] Fijar **D1** (estrategia de `sku`) en `plan.md` con fecha y criterio (drafts permisivos → draft; si no → `skuPattern` con sufijo de colisión) antes de implementar `generateProductVariants`. *Evidencia: `variants` del template con `versions.drafts.autosave` y `drafts.validate` default `false` → opción 2 (draft sin SKU; usuario completa al publicar), fechada 2026-12-24 en `plan.md`; `generateProductVariants` valida la precondición.*
- [x] Confirmar límites compartidos: `MAX_BATCH_DOCS` y `MAX_COMBINATIONS` (256 sugerido) como constantes del template. *Evidencia: `MAX_BATCH_DOCS` de `@flexicms/ai/server` (25) y `MAX_COMBINATIONS = 256` exportado en `templates/basic/src/ai/tools/generate-product-variants.ts`.*

## Fase 2 — `ensureVariantType` (R1, R5.1)

- [x] Implementar en `templates/basic/src/ai/tools/` con `defineFlexiTool`: búsqueda por `name`, reutilización de opciones existentes por `value` dentro del tipo, creación de las que falten con `variantType` prellenada (V2). *Evidencia: `templates/basic/src/ai/tools/ensure-variant-type.ts`.*
- [x] Validación V2/V8 (`label`/`value` requeridos, unicidad por `valueKey`) vía helper de `agent-flows` R6.6; una aprobación por lote; `changedCollections`: `variantTypes` + `variantOptions`. *Evidencia: `runBatchWrite` usado para tipo+opciones, errores seguros para valores ambiguos, `markChanged` condicionado a escrituras efectivas; tests R1.*
- [x] `toModelOutput` compacto (tipo + opciones con IDs y flag `created`); registro en `assistants.admin.tools`. *Evidencia: `toModelOutput` json compacto; `productTools` en `templates/basic/src/ai/tools/index.ts` y `flexicms.config.ts`.*
- [x] Contract tests: idempotencia (segunda llamada no duplica), hit/miss de opciones, validación V2/V8, aprobación única, `changedCollections`. *Evidencia: `test/ai/ai-product-flows.unit.spec.ts` (ensureVariantType: 2 tests) + golden live `golden-add-option-to-type`.*

## Fase 3 — `generateProductVariants` (R2, R5.1)

- [x] Implementar pre-validación V7: producto con `enableVariants: true`, tipos en `products.variantTypes`, listas no vacías, opciones pertenecientes a su tipo. *Evidencia: `generate-product-variants.ts` (lectura latest draft del producto, validación de selecciones/opciones con `overrideAccess: false`), tests V7.*
- [x] Cartesiano server-side con `MAX_COMBINATIONS`; creación vía helper R6.6 con `product`, `options` (un ID por tipo) y `sku` según D1; **sin `title`** en el payload (V9). *Evidencia: `combinationKeyFor`, `runBatchWrite` con `draft: true` y `data: { product, options }`; test captura que `title`/`sku` no se envían.*
- [x] Salto de combinaciones existentes por `combinationKey` (V8) reportadas como `skipped`; all-or-nothing con degradación documentada. *Evidencia: pre-lectura con `showHiddenFields` y set de `combinationKey`; test de re-ejecución `skipped=4` y test de rollback forzado.*
- [x] `changedCollections`: `variants`; `toModelOutput` `{ created, skipped, variants: [{ id, title }] }`; widget por defecto de tabla. *Evidencia: `markChanged({collection:'variants'})` solo con resultados, `toModelOutput` compacto, `templates/basic/src/ai/widgets/ProductVariantsWidget.svelte` registrado en `toolWidgets.generateProductVariants`.*
- [x] Contract tests: pre-validación V7, cartesiano exacto, skip de existentes, cap excedido, D1 (patrón o draft), `title` nunca enviado (assert del payload), aprobación única. *Evidencia: `test/ai/ai-product-flows.unit.spec.ts` (generateProductVariants: 3 tests) + golden live `golden-product-with-variants` + QA navegador widget `f2-generate-variants-widget.png`.*

## Fase 4 — `setProductCategories` (R3, R5.1)

- [x] Implementar resolución de ancestros vía `parent` con protección de ciclos; `includeAncestors` default `true`; `append` default `false` (replace). *Evidencia: `set-product-categories.ts` (`visited` + tope de profundidad, defaults, latest draft con Drafts).*
- [x] Validación de IDs existentes; `changedCategories`: marca `products`; una aprobación. *Evidencia: `findAllDocuments` verifica IDs y error seguro con `Unknown product_categories IDs`; `markChanged({collection:'products'})`; `needsApproval: true`.*
- [x] Contract tests: ancestros completos (hoja + cadena), ciclo protegido, `append`/`replace`, IDs inexistentes, aprobación única. *Evidencia: `test/ai/ai-product-flows.unit.spec.ts` (setProductCategories: 2 tests) + golden live `golden-assign-categories-ancestors` + QA navegador `f6-categories-after-approve.png`.*

## Fase 5 — Guion conversacional y registro (R4)

- [x] Cargar la skill `ai-sdk` para el repaso de composición de instructions con las recipes. *Evidencia: composición aditiva en `createChatHandler` (instructions proyecto + contexto + flow instructions) verificada en tests `flow-instructions.test.ts`.*
- [x] Escribir las instructions del guion en `templates/basic/flexicms.config.ts` (proponer tipos con `content_find`, sugerir ideas contextuales, pedir opciones con ejemplos, confirmar antes de generar, distinguir "sin existencias" vs "nunca existió", categorías como árbol con preguntas de asignación, draft por defecto cuando aplique). *Evidencia: `templates/basic/src/ai/product-flow-instructions.ts` (`PRODUCT_FLOW_INSTRUCTIONS`, `TEMPLATE_ASSISTANT_INSTRUCTIONS`) importado por `flexicms.config.ts`; refinado en la sesión 3 (aprobación como confirmación al borrar).*
- [x] Registrar las tres recipes en `assistants.admin.tools` con widgets solo si el QA lo pide (defaults de tabla primero). *Evidencia: `tools: { weather: weatherTool, ...productTools }`; widget tabla para `generateProductVariants`; sin widgets extra para las otras dos.*
- [x] Documentar el patrón (docs del template o `docs-flexicms/ai/`) como recipe reutilizable. *Evidencia: `docs-flexicms/ai/product-flows.md` + enlace en `docs-flexicms/README.md`.*

## Fase 6 — Iteración con evals/QA navegador (R5.2)

- [x] Ejecutar los golden flows de `specs/ai/evals/` (Fase 5 de esa spec) contra las recipes. *Evidencia: `test/ai/evals/scenarios/product-golden.scenario.ts` (`fixture: 'template'`, `tools: productTools`); `pnpm eval:ai` live con los 4 golden flows en verde.*
- [x] Aplicar el protocolo de iteración (`specs/ai/evals/` R4: loop a/b/c con entradas en `qa-log.md`) refinando instructions/tools hasta que "crear producto con variantes" y "categorías con ancestros" pasen en navegador. *Evidencia: `specs/ai/evals/qa-log.md` sesión 3 (ajuste rama (a) del guion de borrado; golden flows y QA navegador con capturas en `test/ai/evals/transcripts/2026-12-24-2158--qa-browser-product-flows/`).*
- [x] Registrar hallazgos y enmiendas fechadas si aparecen huecos de contrato. *Evidencia: sin huecos de contrato; hallazgo no bloqueante de card de aprobación de tools de proyecto (nombre + botones) anotado en qa-log y plan.*

## Fase 7 — Cierre (R5.3)

- [x] Typecheck/build de `templates/basic`; suites existentes (`test:product-variations`, `test:join-create-prefill`) intactas y en verde. *Evidencia: `pnpm --dir templates/basic typecheck` y `build` en verde; `test/ai/ai-product-flows.unit.spec.ts` 8/8; `product-variations-draft.unit.spec.ts` y `product-categories-hierarchy.int.spec.ts` 4/4; los scripts históricos `test:product-variations`/`join-create-prefill` ya no existen en el `package.json` actual (deuda de migración previa), se cubren con las suites vigentes equivalentes.*
- [x] Re-run completo de evals y suites de las recipes. *Evidencia: `pnpm eval:ai` (15/15), `pnpm --filter @flexicms/ai test` 70/70, `@flexicms/ai-ui` 19/19, `@flexicms/plugin-ai` 17/17, unit central ai 44 pass + 1 skip.*
- [x] Actualizar en el mismo commit `spec.md` (DoD), `plan.md`/`tasks.md` (Estado, incluida D1 resuelta) y la tabla de `specs/README.md`.

## Cierre 2026-12-25 — QA navegador de los golden flows + live PG

- [x] Ejecutar en navegador los golden flows restantes (crear producto con variantes desde cero, añadir opción XXL a Talla, borrar variante S sin existencias y distinguir XL nunca existió) con capturas y asserts de estado. *Evidencia: `specs/ai/evals/qa-log.md` 2026-12-25, `test/ai/evals/transcripts/2026-12-25-1102--qa-browser-ai-golden-f3/` (`g1-*`, `g2-*`, `g3b-*`), DB verificada: Camiseta QA Flujo draft con variantes M/L inventario 10, S eliminada, XXL en Talla sin duplicar tipo.*
- [x] Corregir el hallazgo de borrado en Admin real: `contentTools.delete: true` en `templates/basic/flexicms.config.ts` + meta-test de paridad + doc; re-verificar en navegador. *Evidencia: `templates/basic/flexicms.config.ts`, `test/ai/evals/harness.meta.unit.spec.ts` ("contentTools habilita delete…"), `docs-flexicms/ai/product-flows.md`, `g3a-no-delete-tool-failed.png` → `g3b-a1-content_delete.png`/`g3b-final.png`.*
- [x] Re-run live contra PostgreSQL real (`EVAL_DATABASE_URL`) con las recipes y hooks del template. *Evidencia: `pnpm eval:ai` 15/15, `last-run.json` `database: "postgres"`; fixes asociados en `specs/ai/agent-flows/plan.md` (transacciones anidadas + `content_validate` parcial).*

## Cierre 2026-12-26 — follow-up QA de aprobaciones legibles (R6)

- [x] Resumen legible en la card de aprobación de las tres recipes (tipo/opciones, producto/selecciones, producto/categorías+flags) y fallback genérico para tools app-level, nunca JSON crudo. *Evidencia: `packages/ai-ui/src/approval-summary.ts`, `packages/ai-ui/tests/approval-summary.test.ts` (3 tests nuevos + genérico), `pnpm --filter @flexicms/ai-ui test` 23/23.*
- [x] Refresco en sitio de la vista propia (`products` lista/documento) para que las escrituras del asistente no recarguen la página ni corten el chat (depende de `agent-flows` R4.3 aclarado). *Evidencia: `packages/astro/src/lib/admin-list-bridge.ts`, `packages/astro/src/components/admin/{CollectionView,DocForm,AI/AdminChat}.svelte`, `test/ai/admin-changed-refresh.unit.spec.ts` 7/7.*
