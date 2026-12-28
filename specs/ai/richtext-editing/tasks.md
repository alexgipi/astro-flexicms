# Tasks RichText editing - edición del campo richText por nodos con IA

Checklist de ejecución. Ver `plan.md` para brechas/enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-12-27
- **Estado:** ✅ Implementada y verificada (Fases 1–5 completas: base, puente/propuestas/overlay, tool de chat, controles inline con `field-ai` y fixture/cierre; suites y build del template en verde)

## Fase 0 - Contrato

- [x] Crear `specs/ai/richtext-editing/{spec,plan,tasks}.md`.
- [x] Registrar el progreso en `specs/README.md` y enlazar con `../field-ai/`.

## Fase 1 - Base: sincronización, lectura estructurada, conversor y bloqueo de escritura (R1, R7.2)

- [x] Sincronizar `RichTextEditorRuntime` con cambios externos de `value` (huella canónica `richTextDocFingerprint`, `setContent` sin emitir update, selección acotada; null/vacío normalizado). Evidencia: `packages/astro/src/components/admin/RichText/editor/RichTextEditorRuntime.svelte`.
- [x] Crear helpers de outline/markdown de `RichTextDoc` en `packages/richtext/src/ai.ts` (`ref` por nodo, marks, attrs de `flexiBlock`, filtrado por refs, truncado, fingerprint) con tests (`packages/richtext/src/ai.test.ts`).
- [x] Añadir `richtext: { revision, outline, markdown, truncated? }`, `richTextFormat` y `nodeRefs` a `admin_read_form_fields` para `richText` manteniendo `value` y el resto de campos; tests (`test/ai/admin-client-tools.unit.spec.ts`). Evidencia: `packages/astro/src/lib/admin-form-context.ts`, `packages/ai/src/admin-tools.ts`, `AdminChat.svelte`.
- [x] Implementar `markdownToRichTextDoc`/`richTextDocToMarkdown` completo: Markdown soportado ↔ doc con validación, `blocks` estructurado (`richTextBlocksToDoc`/`richTextBlocksToNodes`), validación de `flexiBlock` contra la config del campo (`richTextBlockValidationOptions` + `formatDraftValue`) y rechazo de HTML/JSON inválido. Evidencia: `packages/richtext/src/ai.ts`, `packages/richtext/src/ai.test.ts`, `packages/astro/src/lib/admin-form-context.ts`, `test/ai/admin-client-tools.unit.spec.ts`.
- [x] Rechazar `admin_set_form_fields` sobre `richText` con editor montado (error guía a `admin_richtext_propose`) y normalizar el fallback de draft sin editor; tests. Evidencia: `packages/astro/src/lib/admin-docform-bridge.ts`, `packages/astro/src/lib/admin-richtext-bridge.ts`, `packages/astro/src/lib/admin-form-context.ts`, `test/ai/admin-client-tools.unit.spec.ts`.
- [x] Actualizar instrucciones de `packages/ai/src/server/admin-tools.ts` y descripciones para el nuevo flujo richText (lectura estructurada, tool `admin_richtext_propose`, bloqueo de `admin_set_form_fields` y selección activa). Evidencia: `packages/ai/src/server/admin-tools.ts`, `packages/ai/tests/admin-tools.test.ts`.

## Fase 2 - Puente del editor y propuestas (R2, R4)

- [x] Crear `admin-richtext-bridge.ts` (registro por path+locale, snapshot/outline/selección/revisión, propose/apply/discard/subscribe) y registrar/liberar desde `RichTextEditorRuntime`. Evidencia: `packages/astro/src/lib/admin-richtext-bridge.ts`, `packages/astro/src/components/admin/RichText/editor/RichTextEditorRuntime.svelte`.
- [x] Implementar resolución de operaciones sobre refs/revisión y aplicación por transacciones ProseMirror con undo único y `oninput`→draft; `flexiBlock` protegidos; fallback sin editor al draft por locale. Evidencia: `packages/astro/src/lib/admin-richtext-operations.ts`, `packages/astro/src/lib/admin-richtext-tool.ts`, `test/ai/admin-client-tools.unit.spec.ts`.
- [x] Implementar el modelo de propuesta/estado (`pending`/`accepted`/`rejected`/`stale`/`superseded`) y las reglas de aceptación total/por operación (`replace_doc` atómico, stale al cambiar revisión, una propuesta por campo). Evidencia: `packages/astro/src/lib/admin-richtext-bridge.ts`, `test/ai/admin-client-tools.unit.spec.ts`.
- [x] Crear diff inline por nodos en el propio editor (tarjeta rojo/verde Antes/Después con Aceptar/Descartar por operación y streaming inline; sin barra de revisión encima del editor), i18n y a11y; tests de componente/SSR. Evidencia: `packages/astro/src/components/admin/RichText/editor/{richtext-ai-diff.ts,RichTextEditorRuntime.svelte}`, `packages/translations/src/languages/{en,es,ca,fr}.ts`, `test/astro/ssr/richtext-field-check.spec.ts`.
- [x] Añadir el widget/tarjeta de chat para `admin_richtext_propose` (resumen, operaciones, estado, streaming) con registro y tests. Evidencia: `packages/ai-ui/src/components/tool-widgets/RichTextProposalWidget.svelte`, `packages/ai-ui/src/tool-widgets.ts`, `packages/ai-ui/tests/{components,tool-widgets}.test.ts`.

## Fase 3 - Tool de chat y contexto de selección (R3, R1.5)

- [x] Definir `admin_richtext_propose` en `packages/ai/src/admin-tools.ts` (schema zod, descripción, flag `proposeRichText`) y en `plugin-ai` (defaults/validación/host). Evidencia: `packages/ai/src/admin-tools.ts`, `packages/ai/src/server/admin-tools.ts`, `packages/plugin-ai/src/plugin.ts`, `packages/ai/tests/admin-tools.test.ts`, `packages/plugin-ai/tests/plugin.test.ts`.
- [x] Implementar el handler cliente en `AdminChat`/módulo: validación/conversión, creación de propuesta, espera de decisión con cancelación, resultado tipado, fallback sin editor. Evidencia: `packages/astro/src/lib/admin-richtext-tool.ts`, `packages/astro/src/components/admin/AI/AdminChat.svelte`, `packages/ai-ui/src/createFlexiChat.ts` (AbortController), `test/ai/admin-client-tools.unit.spec.ts`.
- [x] Contexto de chat con selección/nodo richText activo y sanitización/límites; instrucciones del system prompt. Evidencia: `packages/astro/src/lib/admin-richtext-bridge.ts`, `AdminChat.svelte`, `packages/ai/src/server/admin-tools.ts`, `packages/ai/tests/admin-tools.test.ts`.
- [x] Tests de tool (schema/flag/precedencia/instrucciones) y flujo cliente completo (accepted/rejected/stale/superseded/abort) con bridge mock y documento real. Evidencia: `packages/ai/tests/admin-tools.test.ts`, `test/ai/admin-client-tools.unit.spec.ts`.

## Fase 4 - Controles inline en el editor (R5, R6, R7.2)

- [x] Pasar el descriptor `ai` del campo a `RichTextEditorRuntime` y renderizar acciones en bubble menu (selección) y toolbar (documento/nodo, disparador dentro de la toolbar), respetando `editor.bubbleMenu`; sin botón de IA en `DragHandle`. Evidencia: `FieldRenderer.svelte` (`ai={field.ai}`), `RichTextField.svelte`, `RichTextEditor.svelte`, `RichTextEditorRuntime.svelte`, `packages/richtext/src/{EditorToolbar,DragHandle}.svelte`, `test/astro/ssr/field-ai-actions.spec.ts`.
- [x] Menús y popover de inputs flotantes con floating-ui (`computePosition` + `autoUpdate`) anclados al disparador/selección, cierre con clic fuera y `Esc`, foco inicial en el primer campo, sin doble clic en bubble; + Generar (incluido `ask` y `translate` con locales) llamando a `/api/admin/ai/field` con snapshot y AbortController. Evidencia: `RichTextFloating.svelte`, `RichTextEditorRuntime.svelte`, `packages/astro/src/lib/admin-richtext-inline.ts`, `packages/astro/src/lib/admin-field-ai-client.ts`, tests `field-ai-actions`/`field-ai-client`.
- [x] Vista previa provisional inline en streaming de `delta` sin mutar el documento; al `result` crear propuesta del bridge con diff inline; Aceptar/Descartar y `Esc` en la tarjeta; `message`/error como aviso inline sin propuesta. Evidencia: `richtext-ai-diff.ts`, `RichTextEditorRuntime.svelte`, `admin-richtext-inline.ts` (`proposeRichTextFromActionResult`/`runRichTextInlineAction`), `test/ai/field-ai-client.unit.spec.ts`.
- [x] Integración chat↔editor: abrir chat con objetivo adjunto y leer selección/nodo activo; evitar pisar propuestas activas. Evidencia: `RichTextEditorRuntime.svelte` (`openAiInChat`/`CHAT_OPEN_CHANGE_EVENT`), `admin-richtext-bridge.ts` (`getRichTextChatContext` incluye `ref` de nodo activo), `admin-richtext-inline.ts` (bloqueo si hay propuesta pendiente), `ChatToggle.svelte`.
- [x] Tests de controles inline, conversión de resultados a propuestas, cancelación, errores y casos borde de R6.3. Evidencia: `test/ai/field-ai-client.unit.spec.ts` (conversión doc/node/selección parcial/multi-nodo/bloque, stale, propuesta activa, message, abort/errores), `test/astro/ssr/field-ai-actions.spec.ts`, `test/ai/field-ai-endpoint.test.ts` (cancelación/errores/límites).
- [x] QA y correcciones: selección multi-nodo (`replace_nodes`), aceptar/descartar una operación mantiene y remapea las demás pendientes, propuesta del chat preserva el idioma del contenido con regla explícita en instrucciones, chat sin burbujas de texto vacío. Evidencia: `admin-richtext-inline.ts`, `admin-richtext-operations.ts`, `admin-richtext-bridge.ts`, `RichTextEditorRuntime.svelte`, `packages/ai/src/{admin-tools,server/admin-tools,server/field-ai,field-ai/actions}.ts`, `packages/ai-ui/src/components/ChatMessage.svelte`, tests `test/ai/{field-ai-client,admin-client-tools}.unit.spec.ts`, `packages/ai/tests/admin-tools.test.ts`, `packages/ai-ui/tests/components.test.ts`.

## Fase 5 - Fixture, docs y cierre (R7, R9.1)

- [x] Configurar `ai` en `title` y `rich_body` de `templates/basic/src/collections/pages.ts` (junto con `../field-ai/` R8). Evidencia: `templates/basic/src/collections/pages.ts`.
- [x] Verificar typechecks y build del template sin `AI_GATEWAY_API_KEY`. Evidencia: `pnpm --dir templates/basic typecheck` y `pnpm --dir templates/basic build` en verde.
- [x] Pasar suites de `richtext`/`ai`/`ai-ui`/`plugin-ai`/`astro`/template. Evidencia: `@flexicms/richtext` tests, `pnpm run test:rich-text` 30/30, `pnpm run test:ai` 104/104 ai + 29/29 ai-ui + 19/19 plugin-ai + 90 pass/1 skip central, `test/astro/ssr/{richtext-field-check,field-ai-actions,field-components}.spec.ts` en verde.
- [x] Actualizar `specs/ai/predefined-tools/` (tool/flag/lectura estructurada), `docs-flexicms/ai/` y `specs/README.md` con evidencia; cerrar DoD y sincronizar `Estado` de `plan.md`/`tasks.md`/`spec.md`. Evidencia: `docs-flexicms/ai/field-ai.md`, docs actualizados, `specs/README.md`.
