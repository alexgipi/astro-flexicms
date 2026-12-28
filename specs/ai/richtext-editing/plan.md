# Plan RichText editing - edición del campo richText por nodos con IA

Brechas frente al contrato de `spec.md` y enfoque de implementación. `specs/README.md` es la fuente de progreso.

- **Última actualización:** 2026-12-27
- **Estado:** ✅ Implementada y verificada (Fases 1–5 completas: base, puente/propuestas/overlay, tool de chat, controles inline con `field-ai` y fixture/cierre; suites y build del template en verde)

## Estado actual

- `packages/astro/src/components/admin/RichText/field/RichTextField.svelte` recibe `value` y lo pasa a `RichTextEditor`; `editor/RichTextEditor.svelte` carga dinámicamente `editor/RichTextEditorRuntime.svelte`.
- `RichTextEditorRuntime.svelte` crea el editor Tiptap en `onMount` con `content: toContent(value)` y no reacciona a cambios posteriores de `value`; emite `editor.getJSON()` por `onupdate`. El editor ya tiene `EditorToolbar`, `BubbleMenu`, `DragHandle`, `InsertMenu` (`+`/slash), extensiones de features y `flexiBlock` (ver `packages/richtext/` y `specs/fields/rich-text/`).
- `packages/richtext/src/doc.ts` define `RichTextDoc`, `RICH_TEXT_NODES`/`RICH_TEXT_MARKS`, `validateRichTextDoc`, `collectRichTextBlocks`, `docToPlainText`, `plainTextToDoc`, `isEmptyDoc`. No existe conversor Markdown ↔ documento ni árbol de outline.
- `packages/astro/src/lib/admin-form-context.ts` compacta `richText` a texto plano con `collectRichTextText`; `readFormFieldContexts` devuelve `{ fields, notFound }` con `value` string.
- `packages/astro/src/lib/admin-docform-bridge.ts` expone `applyFormFieldChanges` (atómico con `snapshot`/`restore`, `beginAiWrites`/`endAiWrites`, conflicto por `sinceRevision`) y `updateDraftPath`/`updateDraftPathForLocale` en `DocForm.svelte` con canonicalización `formatAiFieldDraftValue`. No hay puente del editor richText ni propuestas.
- `packages/ai/src/admin-tools.ts` define las client tools `admin_*` (schemas zod, `ADMIN_CLIENT_TOOLS`, `ALL_ADMIN_TOOL_NAMES`) y `packages/ai/src/server/admin-tools.ts` construye el ToolSet/instrucciones; `AdminChat.svelte` registra handlers cliente y `packages/ai-ui/src/client-tools.ts` ejecuta handlers. No existe `admin_richtext_propose`.
- `packages/richtext/src/Editor.ts`/`createEditor.ts` envuelven Tiptap 3.31.3; `docs-flexicms/ai/` no cubre edición richtext. `templates/basic/src/collections/pages.ts` tiene `rich_body` richText con bloques `richContent`/`imageBlock` y `title` text localizado.

## Brechas frente al contrato

| # | Brecha | Requisitos | Estado |
| --- | --- | --- | --- |
| G1 | Sincronización editor↔valor externo (hoy `content` solo en `onMount`) y fallback sin editor montado | R1.1, R2.4 | ✅ Sync editor↔valor (`RichTextEditorRuntime.svelte`, huella canónica) y fallback sin editor vía `DocForm`/`runRichTextProposeTool` con normalizador común (`test/ai/admin-client-tools.unit.spec.ts`) |
| G2 | Lectura estructurada del richText en `admin_read_form_fields` (`outline`/`markdown`/`revision`/`nodeRefs`) e instrucciones del modelo | R1.2, R1.5 | ✅ `richtext` (outline/markdown/revision/nodeRefs/richTextFormat) y revisión canónica unificada; instrucciones del modelo en `packages/ai/src/server/admin-tools.ts` (`packages/richtext/src/ai.ts`, `admin-form-context.ts`, `test/ai/admin-client-tools.unit.spec.ts`, `packages/ai/tests/admin-tools.test.ts`) |
| G3 | Conversor/validador Markdown/bloques ↔ `RichTextDoc` con schema, `flexiBlock` y validación de bloques | R1.3 | ✅ Markdown↔doc, entrada estructurada `blocks`, validación de `flexiBlock` contra la config del campo, canonicalización de ids/attrs y rechazo de HTML/JSON inválido (`packages/richtext/src/ai.ts`, `admin-form-context.ts`, tests) |
| G4 | Bloqueo de `admin_set_form_fields` sobre richText montado y normalización del fallback draft | R1.4 | ✅ `applyFormFieldChanges` bloquea con editor montado y normaliza/valida el fallback (`admin-docform-bridge.ts`, `admin-form-context.ts`, tests) |
| G5 | Puente `RichTextFieldBridge` (snapshot/outline/revisión/selección/propose/apply/discard), aceptación/descarte por operación con remapeo de refs y aplicación por transacciones con undo único | R2.1–R2.5 | ✅ `admin-richtext-bridge.ts` + `admin-richtext-operations.ts` (`replace_nodes`, remapeo de refs) + registro/transacción en `RichTextEditorRuntime.svelte`; tests en `test/ai/admin-client-tools.unit.spec.ts` |
| G6 | Tool cliente `admin_richtext_propose` (schema, flag, operaciones incluida `replace_nodes`, espera hasta resolver todas, idioma del contenido, stale/superseded/abort, chat sin burbujas vacías) y contexto de selección en chat | R1.6, R3.1–R3.6 | ✅ Schema/flag/plugin/instrucciones, handler cliente con espera y abort, fallback y contexto `richTextSelection` (`packages/ai/src/{admin-tools,server/admin-tools}.ts`, `plugin-ai/src/plugin.ts`, `astro/src/lib/admin-richtext-tool.ts`, `AdminChat.svelte`, `ai-ui/src/components/ChatMessage.svelte`, tests) |
| G7 | Modelo de propuesta/diff: diff inline rojo/verde en cada nodo con Aceptar/Descartar, streaming inline, tarjeta widget con streaming y stale | R4.1–R4.6 | ✅ Modelo y estados en el puente, decoraciones ProseMirror y tarjetas inline (`richtext-ai-diff.ts`; sin barra superior) y `RichTextProposalWidget.svelte`; tests/compilación SSR y QA navegador |
| G8 | Controles inline (bubble + toolbar, sin IA en DragHandle), menús/popovers floating-ui con `autoUpdate` y cierre fuera/Esc, Generar, streaming provisional inline, misma propuesta y apertura en chat | R5.1–R5.8 | ✅ `RichTextEditorRuntime.svelte`, `RichTextFloating.svelte`, `EditorToolbar.svelte`, `DragHandle.svelte`, `admin-richtext-inline.ts`, `admin-field-ai-client.ts`; tests `field-ai-actions`/`field-ai-client` y QA navegador |
| G9 | Límites, casos borde, fixture `pages.ts` y cobertura de tests/typecheck/build | R6, R7 | ✅ fixture `pages.ts`; suites `test:ai`/`test:rich-text`/SSR/typechecks/build en verde; casos borde en `field-ai-{endpoint,client}` |
| G10 | Integración con acciones/config de campo (`../field-ai/` R5/R6/R7) | R5.1–R5.4 | ✅ descriptor `FormFieldMeta.ai` → `RichTextField`/`RichTextEditorRuntime`; endpoint `/api/admin/ai/field` y `runRichTextInlineAction` |

## Enfoque

### Base: sync, lectura, conversión y escritura (G1–G4)

- **Sync**: en `RichTextEditorRuntime` comparar el último `doc` emitido/aceptado con el `value` entrante (fingerprint/revisión); si difiere y no viene del propio editor, aplicar `setContent(toContent(value))` conservando selección cuando proceda (mapear posiciones o reubicar al nodo equivalente por ref) y sin disparar `onupdate` circular. `RichTextField.svelte` puede marcar el origen (eco) para evitar rebotes. Cubrir el caso de `value === null`/docs vacíos.
- **Outline**: crear helpers en `packages/richtext/src/ai.ts` (o `outline.ts`) que recorran `RichTextDoc` y produzcan `{ revision?, outline, markdown }`: nodos con `ref` (índices), tipo, texto/marks, attrs de `flexiBlock`, hijos; markdown con `richTextDocToMarkdown`. `admin-form-context.ts` deja de compactar `richText` a texto para la tool y añade `richtext` con truncado/`nodeRefs`; `readFormFieldContexts` mantiene `value` y campos no richText. Tests de `doc.ts`/nuevo módulo.
- **Conversor**: implementar `richTextDocToMarkdown`/`markdownToRichTextDoc` con schema Tiptap/ProseMirror (cliente) y validación estructural + `validateRichTextDoc` (servidor y cliente) usando `RICH_TEXT_NODES`/`RICH_TEXT_MARKS`; `blocks` se convierten en nodos `flexiBlock` validados con `collectRichTextBlocks` y la config de bloques del campo (reutilizar lógica de `formatDraftValue`/validación de `field-form.ts`/`field-errors.ts`). Contenido inline (texto+marks) para selección dentro de textblock. Errores con motivo claro y sin tocar estado.
- **Escritura**: `applyFormFieldChanges`/`DocForm` comprueban si el path es `richText` montado → error guía a `admin_richtext_propose`; en fallback normalizan con el conversor/validador. `admin-tools.ts` (instrucciones) y descripciones de tools actualizadas.

### Puente y propuestas (G5, G7)

- Crear `packages/astro/src/lib/admin-richtext-bridge.ts` con registro por `path`+`locale`, API de R2.2 y suscripciones. `RichTextEditorRuntime` registra/libera el bridge, expone snapshot/outline/selección y aplica operaciones resueltas por transacciones ProseMirror (un dispatch por aceptación, `closeHistory`/`addToHistory` para undo único). El estado de propuestas activas y la revisión viven en el bridge (y se sincronizan con `DocForm` para fallback).
- Diseñar operaciones resueltas contra refs de la revisión: `replace_node`, `insert_before/after`, `delete_node`, `update_block`, `replace_doc`, con validación de `flexiBlock` (no eliminar sin referencia explícita) y de contenido inline/bloque. El mismo resolvedor se usa para la tool (chat) y para las acciones inline del endpoint de `field-ai`.
- Componente de overlay/barra de revisión en `packages/astro/src/components/admin/RichText/AI/` usando decoraciones ProseMirror (`Plugin` con `Decoration.node`/`widget`/`inline`) para pintar rojo/verde/fantasma sin mutar el doc; barra con floating-ui o reutilizando el patrón del `BubbleMenu`. Aceptar por operación cuando sean independientes; `replace_doc` atómico. `stale` automático al cambiar la revisión. Accesibilidad y i18n (`packages/translations`).
- Widget/tarjeta de chat: añadir widget por defecto para `admin_richtext_propose` en `packages/ai-ui` (o en `packages/astro` vía override del descriptor si requiere bridge; preferible `ai-ui` genérico con `summary`/operaciones/estado + evento de stream del handler) registrado en `manifest` de widgets/instrucciones; estados pending/accepted/rejected/stale.

### Tool de chat e integración (G6, G10)

- Añadir a `packages/ai/src/admin-tools.ts` la definición/schema de `admin_richtext_propose` (+ flag `proposeRichText` en `AdminToolsOptions` y defaults/validación), a `ALL_ADMIN_TOOL_NAMES`/`ADMIN_CLIENT_TOOLS`, y a `packages/plugin-ai/src/plugin.ts` el flag en `enabledAdminToolNames`/defaults; tests de `admin-tools`.
- Handler en `AdminChat.svelte` (o módulo cliente extraído): valida/convertir operaciones, crea propuesta en el bridge, espera promesa de decisión con `AbortSignal`, devuelve resultado tipado; si no hay bridge usa fallback draft. La propuesta y su promesa se resuelven desde la UI (overlay/barra o tarjeta del chat); cancelar/abort limpia.
- Contexto de selección: extender el contexto de `AdminChat` con `activeField`/nodo richText cuando el bridge lo exponga (respetar sanitización/límites de `admin-tools.ts`) e instrucciones.
- La integración con `field-ai` para inline se hace tras la Fase 3 de la spec hermana (o en paralelo con la interfaz del endpoint); los tests unitarios pueden mockear el endpoint.

### Controles inline y E2E (G8, G9)

- En `RichTextEditorRuntime`, leer el descriptor `ai` del campo (pasado desde `RichTextField.svelte` vía `FormFieldMeta`) y añadir: acciones `selection` al bubble menu (respetando `editor.bubbleMenu`), acción IA al handle de nodo para `node`, entradas `document`/`ask` en insert menu/toolbar. Popover de inputs (mismo componente/estilos que `FieldAiActions` de `field-ai`) + Generar; llamada SSE al endpoint `/api/admin/ai/field` con AbortController; render de deltas como vista previa provisional (widget/decoración temporal junto al rango/nodo); al `result` → propuesta del bridge; Aceptar/Esc; `aria-live`.
- "Abrir en chat" desde una acción inline: evento/contexto del bridge que `AdminChat` recibe (contexto de chat o mensaje prellenado) con el objetivo seleccionado.
- Fixture `pages.ts` en Fase 5 (requiere `field-ai`): `title` + `rich_body` con `ai`; build sin key. Tests SSR/componentes/unit y suites existentes; actualizar `docs-flexicms/ai/` y `specs/ai/predefined-tools/` (nueva tool/flag/lectura) al cerrar.
