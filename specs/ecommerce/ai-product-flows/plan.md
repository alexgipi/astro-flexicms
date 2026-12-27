# Plan AI product flows — recipes de variantes y categorías (app-level)

Brechas frente al contrato de `spec.md` y enfoque de implementación. `specs/README.md` es la fuente de progreso.

- **Última actualización:** 2026-12-26
- **Estado:** ✅ Implementada y verificada (Fases 0–7 + QA sesión 4 + follow-up 2026-12-26): recipes app-level en `templates/basic/src/ai/tools/` (`ensureVariantType`, `generateProductVariants`, `setProductCategories`) con `defineFlexiTool` + `runBatchWrite`, D1 opción 2, guion en instructions, widget de tabla, `contentTools.delete: true`, contract tests, golden flows live 15/15 (memory y PostgreSQL real), QA navegador de los 4 golden flows, resumen legible de aprobación de las recipes y refresco en sitio en vistas propias (`agent-flows` R4.3).

## Estado actual

- `templates/basic/src/ai/tools/` implementa las tres recipes con una única aprobación por llamada, `overrideAccess: false`, `user`/`req`, `overrideLock: false` en escrituras y `markChanged` (`variantTypes`/`variantOptions`, `variants`, `products`). Exportadas como `productTools` en `tools/index.ts` y registradas en `assistants.admin.tools` (`templates/basic/flexicms.config.ts`).
- **D1 (decisión fechada 2026-12-24, opción 2):** el template configura `variants` con Drafts permisivos (`versions: { drafts: { autosave: true } }`, `drafts.validate` default `false`). `generateProductVariants` crea cada variante como borrador (`draft: true`) con `product` + `options` únicamente, sin `title` (V9, lo recalcula el hook) y sin `sku`; el usuario completa los SKU al publicar. Si la colección no tuviera Drafts permisivos, la recipe falla con un error seguro explícito. Cap exportado `MAX_COMBINATIONS = 256` y `MAX_BATCH_DOCS = 25` (tope de opciones/categorías por llamada).
- `setProductCategories` resuelve ancestros por `parent` con protección de ciclos (`visited` + tope de profundidad), `includeAncestors` default `true`, `append` default `false`, y en productos con Drafts escribe sobre la última versión draft (`draft: true`) para que el Admin lo vea sin publicar.
- Guion conversacional en `templates/basic/src/ai/product-flow-instructions.ts` (`PRODUCT_FLOW_INSTRUCTIONS`/`TEMPLATE_ASSISTANT_INSTRUCTIONS`), consumido por `flexicms.config.ts` y por los golden scenarios live; documentado en `docs-flexicms/ai/product-flows.md` y enlazado en `docs-flexicms/README.md`.
- Widget tabla `templates/basic/src/ai/widgets/ProductVariantsWidget.svelte` registrado en `toolWidgets.generateProductVariants` (`importMap.js` lo descubre vía `admin.chat.toolWidgets`); muestra creadas/saltadas y filas `title`/`id`.
- **QA navegador 2026-12-25 (sesión 4):** golden flows completos ejecutados en el Admin real con capturas en `test/ai/evals/transcripts/2026-12-25-1102--qa-browser-ai-golden-f3/`: crear producto variable desde cero (`Camiseta QA Flujo` draft + Talla S/M/L + 3 variantes draft sin SKU + inventario 10 vía `content_updateMany`), añadir opción XXL reutilizando Talla sin duplicar, eliminar variante S sin existencias distinguiendo XL nunca existió. Hallazgo cerrado: el template no habilitaba `contentTools.delete: true` (el admin real no ofrecía `content_delete`); corregido en `templates/basic/flexicms.config.ts` + meta-test de paridad (8/8). Corrida live PG (`EVAL_DATABASE_URL`) 15/15, incluido el golden completo, tras corregir visibilidad transaccional y preflight parcial (ver `specs/ai/agent-flows/plan.md`).
- Verificación: `test/ai/ai-product-flows.unit.spec.ts` (8 tests: idempotencia, valor ambiguo, V7, cartesiano/D1/V9/`combinationKey`/skip/changed, rollback + cap, ancestros/append/replace/includeAncestors, ciclos/IDs inexistentes, una aprobación); `pnpm --filter @flexicms/ai test` 70/70, `@flexicms/ai-ui` 19/19, `@flexicms/plugin-ai` 17/17, unit central ai 44 pass + 1 skip; `pnpm --dir templates/basic typecheck` y `build` en verde; golden live en `test/ai/evals/scenarios/product-golden.scenario.ts`; QA navegador en `specs/ai/evals/qa-log.md` (sesión 3, capturas en `test/ai/evals/transcripts/2026-12-24-2158--qa-browser-product-flows/`).

## Brechas frente al contrato

| # | Brecha | Requisitos | Estado |
| --- | --- | --- | --- |
| G1 | Sin `ensureVariantType`: el lote tipo+opciones exige N llamadas y N aprobaciones, sin idempotencia | R1 | ✅ Cerrada — `templates/basic/src/ai/tools/ensure-variant-type.ts`, tests R1 en `test/ai/ai-product-flows.unit.spec.ts`, golden `golden-add-option-to-type` |
| G2 | Sin `generateProductVariants`: sin cartesiano server-side con V7/V8, sin cap, sin estrategia de `sku` (D1) | R2 | ✅ Cerrada — `generate-product-variants.ts` (`MAX_COMBINATIONS=256`), D1 opción 2, `ProductVariantsWidget.svelte`, golden `golden-product-with-variants` |
| G3 | Sin `setProductCategories`: sin resolución de ancestros server-side | R3 | ✅ Cerrada — `set-product-categories.ts`, tests de ancestros/ciclos/append/replace, golden `golden-assign-categories-ancestors` |
| G4 | Sin guion conversacional en instructions ni documentación del patrón | R4 | ✅ Cerrada — `product-flow-instructions.ts`, registro en `flexicms.config.ts`, `docs-flexicms/ai/product-flows.md` |
| G5 | Sin verificación: contract tests, golden flows y QA navegador | R5 | ✅ Cerrada — `test/ai/ai-product-flows.unit.spec.ts`, golden flows live en verde, QA navegador sesión 3, typecheck/build template y suites existentes intactas |

## Enfoque

- **Dependencia dura:** `specs/ai/agent-flows/` ya cerrada (helper `runBatchWrite` R6.6, señal `changedCollections` R4, describe consciente R1); las recipes reutilizan `runBatchWrite` y `defineFlexiTool` de `@flexicms/ai/server`.
- **Ubicación:** `templates/basic/src/ai/tools/` (junto a `weather.ts`), registro en `assistants.admin.tools` y widget vía `toolWidgets` app-level; el core no conoce las recipes.
- **D1:** decidida en Fase 1 — opción 2 (draft sin SKU) porque el template tiene Drafts permisivos en `variants`.
- **Guion (R4):** se escribe tras las recipes y se refina con el protocolo de iteración de `specs/ai/evals/` (Fase 6); la sesión 3 ajustó el texto de borrado para que la aprobación sea la confirmación sin preguntas redundantes.

## Decisiones y pendientes de implementación

- ~~D1 — estrategia de `sku`~~ → **opción 2 (draft, SKU al publicar)** fechada 2026-12-24; `generateProductVariants` valida que `variants` tenga Drafts permisivos y falla de forma segura si no.
- `MAX_COMBINATIONS = 256` y `MAX_BATCH_DOCS = 25` exportados/usados en el template.
- `setProductCategories` con `append` default `false` (replace) documentado en la description y en docs.
- Widgets: `generateProductVariants` tiene widget tabla app-level (`ProductVariantsWidget.svelte`); `ensureVariantType`/`setProductCategories` usan el chip genérico y su resultado compacto (`toModelOutput`), evaluar widget propio si el QA lo pide.
- ~~Observación QA (no bloqueante): las cards de aprobación de recipes de proyecto muestran nombre de tool + Approve/Deny (sin resumen de input)~~ → **cerrada 2026-12-26:** `summarizeApprovalInput` resume input legible para `ensureVariantType` (tipo/opciones), `generateProductVariants` (producto/selecciones) y `setProductCategories` (producto/categorías/flags), más fallback genérico para tools app-level; tests en `packages/ai-ui/tests/approval-summary.test.ts`.
