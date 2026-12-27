# Spec AI product flows — recipes de variantes y categorías (app-level)

- **Referencia:** contrato de [`product-variations`](../product-variations/) (V1–V14: slugs/fields canónicos, cardinalidad, `combinationKey`, título server-side), [`ai/predefined-tools`](../../ai/predefined-tools/) (punto de extensión `tools`, widgets, aprobaciones) y [`ai/agent-flows`](../../ai/agent-flows/) (helper de ejecución batch R6.6, describe consciente de referencias R1, instructions de flujo guiado R5).
- **Ámbito:** tools de dominio ecommerce para el asistente Admin en `templates/basic`: `ensureVariantType`, `generateProductVariants`, `setProductCategories`, y el guion conversacional en las instructions del asistente. **App-level** vía `assistants.admin.tools` — sin cambios en el core del CMS.
- **Última actualización:** 2026-12-26
- **Estado:** ✅ Implementada y verificada (2026-12-25; Fases 0–7 + QA sesión 4 + follow-up 2026-12-26): recipes app-level, D1 opción 2, guion en instructions, widget tabla, `contentTools.delete: true` en el template, contract tests, golden flows live 15/15 (memory y PostgreSQL real) y QA navegador de los 4 golden flows (crear producto desde cero, añadir opción, borrar variante sin existencias, categorías con ancestros). Follow-up 2026-12-26: card de aprobación legible para las tres recipes (resumen de input sin JSON crudo) y refresco en sitio de la vista propia sin cortar el chat.
- **Depende de:** [`product-variations`](../product-variations/) (colecciones/campos canónicos y sus hooks), [`ai/predefined-tools`](../../ai/predefined-tools/), [`ai/agent-flows`](../../ai/agent-flows/) (helper R6.6 y señal `changedCollections`), [`ai/evals`](../../ai/evals/) (iteración y verificación de los flujos).
- **Relacionado:** `templates/basic/src/collections/{products,variants,variant-types,variant-options,product-categories}.ts`, `templates/basic/flexicms.config.ts` (registro en `tools`), `templates/basic/src/ai/` (ubicación de las recipes).

## Contexto y decisiones

El flujo conversacional completo de un producto con variantes ("Crea una camiseta" → ¿variable? → proponer tipos → pedir opciones con ejemplos → confirmar selección → generar combinaciones → ajustar existencias) no es realizable con las tools `content_*` solas: exige N llamadas encadenadas por IDs, una aprobación por documento y cálculo cartesiano a mano del modelo. Las recipes encapsulan las operaciones **deterministas y multi-documento** con **una aprobación** por llamada.

Decisiones explícitas:

- **App-level (decisión):** las recipes son negocio del ecommerce del template, no del CMS. Viven en `templates/basic/src/ai/tools/` y se registran en `assistants.admin.tools` — el punto de extensión diseñado en `predefined-tools`. Promoverlas a plugin solo si una segunda app lo necesita (desviación documentada, no anticipada).
- **Deterministas y multi-documento:** cada recipe encapsula lo que el modelo no debe orquestar a mano: cartesiano con V7/V8 (R2), lote tipo+opciones idempotente (R1), cadena de ancestros (R3). Una aprobación por llamada (frente a N aprobaciones de `content_create` hoy).
- **`title` nunca se envía:** V9 de product-variations — el servidor recalcula el título en cada create/update y no acepta el enviado por el cliente como fuente de verdad.
- **`sku` (D1, decisión pendiente en `plan.md`):** `variants.sku` es único y requerido (V5). `generateProductVariants` aplica un patrón auto-derivado (`skuPattern` con claves de opciones) o crea como draft si la colección permite drafts incompletos; la decisión se fija **antes** de implementar.
- **Reutilización del core:** las recipes usan el helper de ejecución batch de `agent-flows` R6.6 (loop + ventana transaccional + reporte de degradación) y se benefician del describe consciente de referencias (`agent-flows` R1) y de los principios de instructions (R5).
- **El guion conversacional es del modelo:** proponer tipos existentes, sugerir ideas contextuales ("Tipo de tela, Estampado..."), pedir opciones con ejemplos, confirmar antes de generar y distinguir "sin existencias" (update `inventory`) de "nunca existió" (delete) viven en las instructions del asistente del template; no es una máquina de estados en código.
- **Fundación AI SDK:** las recipes se definen con `defineFlexiTool` y reutilizan el ciclo de aprobación/widgets existente; la instrucción de cargar la skill `ai-sdk` (contrastar con `migrate-ai-sdk-v6-to-v7` ante discrepancias) vive como primera tarea de cada fase en `tasks.md`.

## Requisitos

### R1 — `ensureVariantType`

- **R1.1** Input `{ name (requerido), label?, options: [{ label, value? }] (1–MAX_BATCH_DOCS) }`, `needsApproval: true`, una aprobación para todo el lote.
- **R1.2** Idempotente: encuentra el tipo por `name` (equals en `variantTypes.name`); para las opciones reutiliza las existentes por `value` dentro del tipo (`variantOptions` con `variantType` prellenada, V2) y crea solo las que falten. Devuelve `{ variantType: { id, name }, created: boolean, options: [{ id, label, value, created }] }`.
- **R1.3** Valida contra el contrato V2 (`variantType` requerida, `label`/`value` requeridos) y la unicidad de valor dentro del tipo (`valueKey`, V8); usa el helper de `agent-flows` R6.6; marca `changedCollections`: `variantTypes` + `variantOptions`.
- **R1.4** `toModelOutput` compacto (tipo + opciones con IDs, sin documentos completos); errores seguros con candidatos cuando hay ambigüedad de `value`.

### R2 — `generateProductVariants`

- **R2.1** Input `{ product (id), selections: { [variantTypeId]: [variantOptionId, ...] } }`, `needsApproval: true`, una aprobación para todo el cartesiano.
- **R2.2** Pre-validación (V7): el producto existe y tiene `enableVariants: true`; los tipos de `selections` pertenecen a `products.variantTypes`; cada lista de opciones es no vacía y cada opción pertenece a su tipo.
- **R2.3** Cartesiano server-side de las selecciones con cap exportado `MAX_COMBINATIONS` (256 sugerido; error claro si excede). Crea documentos en `variants` con `product`, `options` (exactamente un ID por tipo configurado) y `sku` según D1. **Nunca envía `title`** (V9: lo recalcula el servidor).
- **R2.4** Salta combinaciones ya existentes (`combinationKey`, V8) reportándolas como `skipped`; semántica all-or-nothing del helper (degradación stop-on-first-error documentada).
- **R2.5** Marca `changedCollections`: `variants`; no toca `products` (los tipos se asignan con `content_update`, fuera de esta recipe).
- **R2.6** Output compacto `{ created: n, skipped: n, variants: [{ id, title }] }` + widget por defecto de tabla (paridad `predefined-tools` R9).

### R3 — `setProductCategories`

- **R3.1** Input `{ product (id), categories: [id...] (1–MAX_BATCH_DOCS), includeAncestors?: true (default), append?: false (default) }`, `needsApproval: true`.
- **R3.2** Resuelve la cadena de ancestros vía `parent` (`admin.tree.parentField` de `product_categories`) hasta la raíz con protección contra ciclos; con `includeAncestors` la selección final es hojas + ancestros; `append: false` sustituye el valor actual de `products.categories`, `append: true` hace unión con el valor existente.
- **R3.3** Valida existencia de los IDs; marca `changedCollections`: `products`.

### R4 — Guion conversacional (instructions del asistente del template)

- **R4.1** `templates/basic/flexicms.config.ts` incluye instructions con el guion: proponer `variantTypes` existentes (`content_find`) y sugerir ideas contextuales al producto; pedir opciones con ejemplos ("Ej: Algodón, Sintética..."); confirmar la selección antes de `generateProductVariants`; distinguir "sin existencias" (update de `inventory`) de "nunca existió" (delete de la variante); proponer categorías como árbol (`content_find` sobre `product_categories`) y preguntar dudas de asignación (p. ej. hombre/mujer); crear como draft por defecto cuando aplique (paridad `agent-flows` R5.1d). Para que el flujo de borrado exista en el Admin real, el template habilita `contentTools.delete: true` (además de `write: true`); sin ese flag `content_delete` no se anuncia al modelo. *(Aclarado 2026-12-25 por QA navegador: `contentTools.delete: true` + meta-test de paridad.)*
- **R4.2** El texto literal del guion es ajustable vía el protocolo de iteración de `specs/ai/evals/` (R4 de esa spec) sin cambio de contrato; los principios del guion sí son contrato.
- **R4.3** Documentación del patrón en el template (o `docs-flexicms/ai/`) para reutilizarlo como recipe en otras apps.

### R5 — Verificación

- **R5.1** Contract tests de las tres recipes (adapter memory + Local API real): idempotencia de `ensureVariantType`, pre-validación V7, salto de combinaciones por `combinationKey`, cap de combinaciones, ancestros con protección de ciclos, `append`/`replace`, una aprobación por llamada, `changedCollections` correctas, D1 aplicado y `title` nunca enviado (V9).
- **R5.2** Golden flows de `specs/ai/evals/` (Fase 5 de esa spec) + QA navegador con el protocolo de iteración hasta que pasen.
- **R5.3** Typecheck/build de `templates/basic`; suites existentes (`test:product-variations`, `test:join-create-prefill`) intactas.

### R6 — Aprobación legible de las recipes (aclarado 2026-12-26)

- **R6.1** La card de aprobación de `ensureVariantType`, `generateProductVariants` y `setProductCategories` muestra un resumen legible del input vía `summarizeApprovalInput` (`@flexicms/ai-ui`): tipo + opciones, producto + selecciones por tipo, y producto + categorías + flags `includeAncestors`/`append`, respectivamente; nunca el JSON crudo.
- **R6.2** El resumen es genérico para cualquier tool app-level adicional (fallback legible de arrays/objetos inline) y no cambia el comportamiento de los built-ins `content_*`/`admin_*` no batch.

## Definition of Done

- [x] R1: `ensureVariantType` idempotente con una aprobación, validación V2/V8 y `changedCollections`. *Evidencia: `templates/basic/src/ai/tools/ensure-variant-type.ts`, tests R1 en `test/ai/ai-product-flows.unit.spec.ts` y golden live `golden-add-option-to-type`; QA navegador 2026-12-25 añadió XXL a Talla reutilizando tipo sin duplicar (`g2-a1-ensureVariantType.png`); corrida PG detectó y cerró el 404 de lectura transaccional en `prepareVariantOption` (fix core `operationDb`/req de hooks).*
- [x] R2: `generateProductVariants` con cartesiano V7/V8, cap, `skipped` de existentes, `sku` según D1 (opción 2: drafts sin SKU hasta publicar), `title` nunca enviado y widget de tabla. *Evidencia: `generate-product-variants.ts` (`MAX_COMBINATIONS = 256`), `ProductVariantsWidget.svelte`, tests R2, golden live `golden-product-with-variants`, QA 2026-12-25 en navegador desde cero (`g1-a1-generateProductVariants.png`, 3 variantes S/M/L drafts sin SKU, inventario 10 vía `content_updateMany` en `g1-a2-content_updateMany.png`) y corrida live PG 15/15.*
- [x] R3: `setProductCategories` con ancestros (con protección de ciclos) y semántica `append`/`replace`. *Evidencia: `set-product-categories.ts`, tests R3, golden live `golden-assign-categories-ancestors` y QA `f6-categories-after-approve.png`.*
- [x] R4: guion conversacional en las instructions del template con los principios de R4.1 y documentación del patrón; `contentTools.delete: true` para el borrado de variantes. *Evidencia: `templates/basic/src/ai/product-flow-instructions.ts`, `templates/basic/flexicms.config.ts` (`delete: true` + meta-test de paridad en `harness.meta.unit.spec.ts`), `docs-flexicms/ai/product-flows.md`, `qa-log.md` 2026-12-25 (`content_delete` aprobado en navegador y XL reportado como nunca existido, `g3b-*`).*
- [x] R5: contract tests, golden flows de evals y QA navegador en verde; suites existentes intactas; `spec.md`/`plan.md`/`tasks.md`/`specs/README.md` actualizados en el mismo commit al cerrar fase. *Evidencia: `test/ai/ai-product-flows.unit.spec.ts` 8/8, `pnpm eval:ai` 15/15 en memory y 15/15 con `EVAL_DATABASE_URL` PostgreSQL, `test/ai/evals/qa-log.md` sesiones 3 y 4 (`2026-12-25-1102--qa-browser-ai-golden-f3/`), `pnpm --dir templates/basic typecheck` y `build`, unit central ai.*
- [x] R6: resumen legible de aprobación de las tres recipes + fallback genérico app-level, sin JSON crudo. *Evidencia: `packages/ai-ui/src/approval-summary.ts` (ramas `ensureVariantType`/`generateProductVariants`/`setProductCategories` + fallback genérico), `packages/ai-ui/tests/approval-summary.test.ts` (8/8), render en `ChatMessage.svelte`; follow-up 2026-12-26.*

## Fuera de alcance

- Matriz inline de variantes en UI, inventario transaccional, checkout y conversiones (ya fuera en `product-variations`).
- Promoción a plugin core (decisión app-level; re-evaluar solo si otra app necesita los mismos slugs canónicos).
- Widget interactivo de selección en el chat (candidato; el guion V1 usa checklists markdown del modelo).
- Tools de negocio no-ecommerce y modificación de las colecciones canónicas (los fields siguen el contrato V1–V14).
