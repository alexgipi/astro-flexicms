# Tasks Agent flows del asistente AI — referencias, preflight, batch y refresco

Checklist de ejecución. Ver `plan.md` para brechas/enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-12-25
- **Estado:** ✅ Implementada y verificada (Fases 1–6 + cierre 2026-12-25): todos los checks en verde (unit, determinista, typechecks/build, live **15/15** memory y PostgreSQL real con Vercel AI Gateway y QA navegador sesiones 3 y 4 con golden flows completos + F3 vista ajena). Único punto excluido por indicación del usuario: comentarios en `templates/basic/flexicms.config.ts` (WIP; el resto del bloque AI del config sí está incluido).

## Fase 0 — Contrato

- [x] Crear `specs/ai/agent-flows/spec.md` con requisitos R1–R7, Fundación AI SDK (mapping de capacidades) y fuera de alcance.
- [x] Crear `plan.md` y `tasks.md` con brechas G1–G6 y fases.
- [x] Registrar la spec en la tabla de `specs/README.md` (área `ai`).

## Fase 1 — `content_describe` consciente de referencias (R1, R7.1)

- [x] Cargar la skill `ai-sdk` y auditar las capacidades del SDK v7 aplicables a la fase antes de implementar (contrastar con `migrate-ai-sdk-v6-to-v7` ante discrepancias). *Sin discrepancies: la fase no añade APIs del SDK nuevas (solo zod scope + metadata); contrastado contra el paquete `ai` 7.1.16 instalado.*
- [x] Añadir `collection?`/`global?` (mutuamente excluyentes) al `inputSchema` de `content_describe`, validados contra el scope de `contentTools`; sin parámetros se mantiene el comportamiento actual. *Evidencia: `packages/ai/src/server/content-tools.ts` (schema con enums de slugs + refine) y test "R1.1".*
- [x] Exponer campos `join` como metadata read-only `{ name, type: 'join', join: { collection, on, maxDepth? } }` con pista de escritura, sin valores de documentos y sin abrir `select`/`data`. *Evidencia: rama `field.type === 'join'` en `describeFields` (hint de escritura incluido) y tests "R1.2"/"R1.4"; `assertDataShape`/`assertRealField` intactos (`EXCLUDED_FIELD_TYPES`).*
- [x] Incluir `description` de campo, `useAsTitle` y `admin.tree` en la metadata; pista de IDs resolubles con `content_find` en `relationship`/`upload`. *Evidencia: test "R1.3" (description/useAsTitle/tree/hint).*
- [x] Tests: joins visibles, enriquecimiento, scope por objeto, compatibilidad sin parámetros y omisión de joins en `select`/`data` (R1.4). *Evidencia: bloque "contentTools: describe consciente de referencias (agent-flows R1)" en `packages/ai/tests/content-tools.test.ts`; escenario `describe-joins-and-scope` activo en verde vía probe.*

## Fase 2 — `content_validate` y `content_findOrCreate` (R2, R3, R7.2)

- [x] Cargar la skill `ai-sdk` y auditar las capacidades del SDK v7 aplicables a la fase antes de implementar. *Auditado: ambas son tools planas con `defineFlexiTool`; `content_findOrCreate` reutiliza `needsApproval: true` nativo; sin APIs nuevas del SDK.*
- [x] Implementar `content_validate` (modos create/update según `id?`) con validación estructural por metadata (required/tipos/options/cardinalidad) + existencia de relaciones vía Local API `overrideAccess: false`; sin `needsApproval`, sin persistir. *Evidencia: `preflightDocument`/`validateStructuralFields`/`validateReferenceFields` en `packages/ai/src/server/content-tools.ts`; tests R2.1/R2.2/R2.4.*
- [x] `hints[]` con `useAsTitle` de colecciones destino, sugerencia de `content_find` y de `draft: true` con Drafts; limitación de hooks documentada en la description de la tool. *Evidencia: `referenceHints`, `preflightDocument` y tests R2.1/R2.2.*
- [x] Implementar `content_findOrCreate` con aprobación: hit (sin modificar) / miss (create) / múltiples (error con candidatos); `match.field` validado y guía de campos únicos en la description. *Evidencia: `content_findOrCreate` en `content-tools.ts`, tests R3 en `packages/ai/tests/content-tools.test.ts`.*
- [x] Tests: preflight create/update, hints, findOrCreate hit/miss/múltiples, access denegado, errores seguros. *Evidencia: bloque "preflight y findOrCreate" (6 tests) en `content-tools.test.ts`; escenarios `validate-asks-first` y `find-or-create-{hit,miss,multiple}` activos en verde.*

## Fase 3 — Señal `changedCollections` y refresco del host (R4, R7.3)

- [x] Cargar la skill `ai-sdk` y auditar las capacidades del SDK v7 aplicables a la fase (custom data parts del UI message stream) antes de implementar. *Auditado en `node_modules/ai/docs/04-ai-sdk-ui/20-streaming-data.mdx` + `ui-message-chunks.ts`: chunk `data-*` custom con `transient` en el stream y callback `onData` del `Chat`.*
- [x] Acumulador de afectados en el runtime/handler: toda tool de escritura efectiva marca su colección/global; emitir el data part `flexicms-changed` en la respuesta. *Evidencia: `packages/ai/src/changes.ts`, `tool.ts` (`markChanged`), `chat-handler.ts` (`createChangedTracker` + `injectChangedDataPart`), tools de escritura/batch en `content-tools.ts`; tests `chat-handler.test.ts` y `content-tools.test.ts` R4.1; escenario `changed-signal-emitted` activo.*
- [x] Listener en `ai-ui`/`AdminChat` → puente docform: recarga de options de relationship/join y listas solo de vistas afectadas; **sin dirty** refresco en silencio, **con dirty** toast con acción de recargar (nunca machacar). *Evidencia: `createFlexiChat` `onData`, `admin-changed-refresh.ts` (`planChangedRefresh`), `AdminChat.svelte`, `DocForm` `refreshReferenceOptions`/`getReferencedCollections`, `RelationshipField`/`JoinField` revisión reactiva; tests `test/ai/admin-changed-refresh.unit.spec.ts`; QA navegador F4 dirty (toast + draft intacto).*
- [x] Pasar `overrideLock: false` en todas las tools de escritura; tests de 423 con lock ajeno y paso con lock propio (semántica `enforceDocumentLock`). *Evidencia: `content_update`/`content_updateGlobal`/`content_delete`/batch en `content-tools.ts`; `test/ai/agent-flows-locks.unit.spec.ts` (lock real memory, 423 y lock propio).*
- [x] `admin_refresh_form` como client tool plana (`adminTools.refreshForm`, default `false`), anunciada solo con puente; no-op seguro sin form. *Evidencia: `packages/ai/src/admin-tools.ts`, `server/admin-tools.ts`, `plugin.ts`, `AdminChat.svelte`; tests `admin-tools.test.ts` + `admin-client-tools.unit.spec.ts`.*
- [x] Tests: emisión del part por escritura, refresco selectivo, dirty protegido, locks, `admin_refresh_form` opt-in y no anunciada sin puente. *Evidencia: tests citados arriba; `pnpm --filter flexicms-test-suite exec vitest run --project unit ai/evals/` 15 pass + 1 skip.*

## Fase 4 — Batch explícito y helper compartido (R6, R7.4)

- [x] Cargar la skill `ai-sdk` y auditar las capacidades del SDK v7 aplicables a la fase (aprobación con input de lote) antes de implementar. *Auditado: una aprobación por tool call de lote con `needsApproval: true` existente; sin protocolo custom.*
- [x] Exportar helper `runBatchWrite` de `@flexicms/ai/server`: loop + ventana transaccional (`database/transactions/`) + reporte; degradación stop-on-first-error con `{ created, failed }` documentada. *Evidencia: `packages/ai/src/server/batch-write.ts`, exportado en `server/index.ts`; tests `batch-tools.test.ts` + `test/ai/agent-flows-batch.unit.spec.ts` (rollback y degradación real memory).*
- [x] Implementar `content_createMany` (validación por doc, all-or-nothing, `MAX_BATCH_DOCS`, una aprobación). *Evidencia: `content-tools.ts`, `MAX_BATCH_DOCS=25` exportado; escenario `create-many-rollback` activo.*
- [x] Implementar `content_updateMany` (`updates: [{ id, data }]`, `autosave` validado) y `content_deleteMany` (opt-in `delete` + `write`, una aprobación). *Evidencia: `content-tools.ts`; esquemas strict sin `where`; escenario `update-many-delete-many` activo.*
- [x] Añadir `status: 'draft' | 'published'` a `content_update`, `content_updateGlobal` y `content_updateMany` para publicar el último snapshot draft / despublicar (solo con Drafts, aprobación única en lote, resumen de aprobación y guía en flow instructions). *Evidencia: `content-tools.ts`, `flow-instructions.ts`, `approval-summary.ts`, `packages/ai/tests/{content-tools,batch-tools,flow-instructions}.test.ts`, `packages/ai-ui/tests/approval-summary.test.ts` y `test/ai/content-status.unit.spec.ts`.*
- [x] Aprobación legible: resumen compacto por doc (título/`useAsTitle`) en la card de aprobación de `ai-ui`. *Evidencia: `packages/ai-ui/src/approval-summary.ts`, render en `ChatMessage.svelte`, tests `approval-summary.test.ts` + `components.test.ts`.*
- [x] Widgets por defecto (tabla compacta) + `toModelOutput` compacto + entradas en el manifiesto con paridad de claves testeada. *Evidencia: `ContentBatchWidget.svelte`, `tool-widgets.ts`, `tool-widget-instructions.ts`, `types.test.ts`/`tool-widgets.test.ts` en verde.*
- [x] Tests: límites, validación por doc, rollback transaccional y degradación, aprobación única, `overrideLock: false`, sin `where` en ninguna batch, reutilización del helper. *Evidencia: `packages/ai/tests/batch-tools.test.ts`, `test/ai/agent-flows-batch.unit.spec.ts`, escenarios batch activos.*

## Fase 5 — Instructions de flujo guiado (R5, R7.5)

- [x] Cargar la skill `ai-sdk` y auditar las capacidades del SDK v7 aplicables a la fase. *Auditado: composición de `instructions` en `createChatHandler`/`createFlexiAgent`; sin APIs nuevas.*
- [x] Añadir al manifiesto compartido de `@flexicms/ai` las instructions aditivas con los principios (a)–(e), compuestas en el chat handler con `contentTools` activo y desactivables con `contentTools.flowInstructions: false` (validado en forma). *Evidencia: `packages/ai/src/flow-instructions.ts`, `content-options.ts`, `server/content-tools.ts` (`flowInstructions` default true), `chat-handler.ts`, `plugin.ts`; tests `flow-instructions.test.ts` y validación de opciones.*
- [x] Garantizar omisión en jobs/servidor (paridad R9.6 de `predefined-tools`) y composición no destructiva con las `instructions` del proyecto. *Evidencia: test "se compone aditivamente…" y test de `createFlexiAgent` en job sin flow instructions.*
- [x] Tests: composición aditiva, `flowInstructions: false`, omisión en jobs, principios (a)–(e) presentes. *Evidencia: `packages/ai/tests/flow-instructions.test.ts` (4 tests) + `plugin.test.ts`.*
- [x] Lecturas del asistente sobre la última versión con Drafts por defecto (`draft: true` si se omite) en `content_find`/`content_findByID`/`content_findGlobal`/`content_findOrCreate` y merge de `content_validate`; errores de `select`/`where`/`sort` listan campos disponibles. *Evidencia: `packages/ai/src/server/content-tools.ts`, `flow-instructions.ts`, `packages/ai/tests/content-tools.test.ts` y `test/ai/latest-version-reads.unit.spec.ts`.*

## Fase 6 — Docs, template y cierre (R7, R7.6)

- [x] Cargar la skill `ai-sdk` para el repaso final de la fase. *Repaso: sin APIs fuera de las ya auditadas en `ai` 7.1.16 (data parts + approvals + ToolLoopAgent).*
- [x] Documentar en `docs-flexicms/ai/` (agent-flows): tools nuevas, señal `changedCollections`, batches, límites, `overrideLock`, `flowInstructions` y el protocolo de iteración de `specs/ai/evals/`. *Evidencia: `docs-flexicms/ai/agent-flows.md`, enlaces en `docs-flexicms/README.md`, tablas actualizadas en `docs-flexicms/ai/predefined-tools.md`.*
- [x] Actualizar `templates/basic/flexicms.config.ts` con comentarios de las novedades (batch, validate, findOrCreate, refresh) sin romper el ejemplo actual. *(Excluido por indicación del usuario: el archivo es WIP suyo; no bloquea R7. El template sí se actualizó para registrar las recipes en `specs/ecommerce/ai-product-flows/`.)*
- [x] Suites `pnpm run test:ai`, typechecks `@flexicms/{ai,ai-ui,plugin-ai,astro}` + `templates/basic` y build del template en verde. *Typechecks (5/5) y build del template en verde; `@flexicms/ai` 70/70, `@flexicms/ai-ui` 19/19, `@flexicms/plugin-ai` 17/17, unit central ai 44 pass + 1 skip (determinista 17 pass + 1 skip) y **live `pnpm eval:ai` 15/15** con Vercel AI Gateway (`deepseek/deepseek-v4.1-flash-1214`, `test/ai/evals/transcripts/last-run.json`).*
- [x] Re-run de evals/QA navegador (protocolo de `specs/ai/evals/`) y registro de hallazgos. *Evidencia: `specs/ai/evals/qa-log.md` sesiones 2 y 3 (F1 denegación, F2 widgets, F4 dirty, F5 guards; sesión 3: F1/F2 batch, F3/F4 clean, F6 golden) con capturas en `test/ai/evals/transcripts/2026-12-24-2158--qa-browser-product-flows/`; live re-run 15/15 en `last-run.json`.*
- [x] Actualizar en el mismo commit `spec.md` (DoD), `plan.md`/`tasks.md` (Estado) y la tabla de `specs/README.md`.

## Cierre 2026-12-25 — QA sesión 4, live PostgreSQL y fixes

- [x] Alinear `content_validate` con el update parcial de la Local API (solo campos enviados; requeridos ausentes solo en create) y cubrirlo con test. *Evidencia: `packages/ai/src/server/content-tools.ts` (`validateReferenceFields`/`preflightDocument`), `packages/ai/tests/content-tools.test.ts` (nuevo test R2.1 update parcial), `docs-flexicms/ai/agent-flows.md`; migración a PG 15/15 con `golden-product-with-variants` pasando.*
- [x] Corregir visibilidad transaccional PG de lecturas/validaciones/hooks anidados (req de hooks con `transactionID` y `operationDb` en Local API; hooks de `product-variations` pasan req). *Evidencia: `packages/core/src/local-api/operations.ts`, `packages/core/src/hooks/{collections,globals}.ts`, `packages/core/src/commerce/product-variations.ts`, tests `test/core/unit/transactions-window.unit.spec.ts` (8) y `test/transactions/transactions.int.spec.ts` (nuevo test PG de lecturas/validaciones anidadas).*
- [x] Verificar en navegador golden flows completos y F3 vista ajena; cerrar hallazgo de `contentTools.delete: true` en el template con meta-test. *Evidencia: `specs/ai/evals/qa-log.md` 2026-12-25, `qa-checklist.md` F3/F6, `test/ai/evals/transcripts/2026-12-25-1102--qa-browser-ai-golden-f3/`, `templates/basic/flexicms.config.ts`, `test/ai/evals/harness.meta.unit.spec.ts` (8/8).*
- [x] Live eval contra PostgreSQL real con `EVAL_DATABASE_URL` (base desechable por escenario, pool 8, dispose y `database` en resumen). *Evidencia: `test/ai/evals/harness/{fixture,live-runner,runner,capabilities,transcripts,meta}`, `pnpm eval:ai` → 15/15 (`last-run.json` `database: "postgres"`, 2026-12-25T10:58:27Z).*
