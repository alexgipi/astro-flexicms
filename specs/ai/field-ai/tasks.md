# Tasks Field AI - acciones de IA en campos del Admin

Checklist de ejecución. Ver `plan.md` para brechas/enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-12-27
- **Estado:** ✅ Implementada y verificada (Fases 1–6 completas: config global/campo y descriptor saneado, catálogo built-in, acciones custom prompt/`run`, contexto automático y resolver por campo, endpoint `/api/admin/ai/field` con streaming, UI común de campo, fixture `pages.ts` e inline richText; suites y build del template en verde)

## Fase 0 - Contrato

- [x] Crear `specs/ai/field-ai/{spec,plan,tasks}.md`.
- [x] Enlazar con `specs/ai/richtext-editing/` y registrar el progreso en `specs/README.md`.

## Fase 1 - Configuración global y por campo (R1, R2, R3, R9.1)

- [x] Definir tipos públicos en `packages/ai` (`FieldAiOptions`, `FieldAiFieldOptions`, `FieldAiAction*`, `FieldAiContext*`, `FieldAiActionResult`, `AI_FIELD_AI_LIMITS`) y exportarlos. Evidencia: `packages/ai/src/field-ai/{types,actions}.ts`, `packages/ai/src/index.ts`.
- [x] Añadir `ai?: false | FieldAiFieldOptions` a `FieldBase` en `packages/core/src/flexi/types.ts` (sin romper el resto de tipos). Evidencia: augmentación en `packages/ai/src/index.ts`; `FormFieldMeta.ai` en `packages/core/src/admin/{field-ai-meta,form-meta}.ts`.
- [x] Añadir `fieldAi?: false | FieldAiOptions` a `AiPluginOptions` y su validación en `plugin-ai` (rechazar `context` global, claves desconocidas, ids reservados/colisiones). Evidencia: `packages/plugin-ai/src/plugin.ts`, `packages/ai/src/field-ai/config.ts`, `packages/plugin-ai/tests/plugin.test.ts`.
- [x] Implementar resolución/merge de defaults, modelo, instrucciones, acciones y tools (precedencia R1.4/R2.2) y activación R1.3. Evidencia: `packages/ai/src/field-ai/config.ts` (`compileFieldAiConfig`), `packages/ai/tests/field-ai-config.test.ts`.
- [x] Implementar el catálogo built-in con labels, scopes por tipo, inputs y prompts por defecto; aplicar overrides y orden. Evidencia: `packages/ai/src/field-ai/actions.ts` (`BUILTIN_FIELD_AI_ACTIONS`, `normalizeFieldAiInputs`), tests `field-ai-config`.
- [x] Recorrer la config de colecciones/globals (incluidos campos anidados) y compilar el descriptor saneado por campo; validar acciones/inputs/scopes/context en `aiPlugin`. Evidencia: `packages/ai/src/field-ai/config.ts` (`walkFields`, `FIELD_AI_DESCRIPTOR_SYMBOL`), `packages/core/src/flexi/client-field.ts` (preserva símbolo en `sanitizeFields`), `packages/ai/tests/field-ai-config.test.ts`.
- [x] Tests de config: defaults, precedencia, validación, reservados, descriptor sin filtrar modelo/prompt/tools/funciones. Evidencia: `packages/ai/tests/field-ai-config.test.ts`, `packages/plugin-ai/tests/plugin.test.ts`.

## Fase 2 - Contexto por campo (R5, R9.3)

- [x] Implementar `buildAutoFieldContext` por tipo: `text`/`textarea`, `richText` (hook al puente), `blocks` (config real de bloques + valores simplificados), `array`, `group`, `select`/`radio`, `relationship`/`upload`, resto. Evidencia: `packages/ai/src/field-ai/context.ts`, `packages/ai/tests/field-ai-context.test.ts`.
- [x] Implementar `FieldAiContextArgs` y la ejecución de `field.ai.context` (`false`, función, `{ mode, build }`) con `extend`/`replace`, async y `autoContext`. Evidencia: `packages/ai/src/field-ai/context.ts` (`resolveFieldContext`), tests `field-ai-context`.
- [x] Validar/normalizar el snapshot del draft en servidor (límites, dato no confiable) y truncar el contexto resultante. Evidencia: `packages/ai/src/field-ai/{schema,context}.ts`, tests `field-ai-context`/`field-ai-endpoint`.
- [x] Tests: contexto automático de `blocks`/`array`/`select`/`richText`; resolver que lee `field`, `value`, `siblingData`, `document` y `config`; `extend`/`replace`/`false`; truncado y seguridad. Evidencia: `packages/ai/tests/field-ai-context.test.ts`.

## Fase 3 - Acciones custom, endpoint y ejecución (R4, R6, R9.2)

- [x] Implementar inputs declarativos y su validación server-side; interpolación segura de variables de plantilla. Evidencia: `packages/ai/src/field-ai/actions.ts` (`normalizeFieldAiInputs`/`validateFieldAiInputValue`), `packages/ai/src/server/field-ai.ts` (`interpolateFieldAiTemplate`), tests `field-ai-endpoint`.
- [x] Implementar ejecución de built-in/prompt con AI SDK (`streamText`/`generateText`), modelo resuelto, tools opcionales con runtime `{ flexicms, req, user, source: 'field-action' }` y mapeo a `FieldAiActionResult`. Evidencia: `packages/ai/src/server/field-ai.ts`, `packages/ai/src/server/tool.ts` (`source: 'field-action'`), tests `field-ai-endpoint`.
- [x] Implementar ejecución de `run` con `FieldAiActionContext` (`runtime`, `model`, `generate`, `target`, `field`, `context`) y normalización del resultado. Evidencia: `packages/ai/src/server/field-ai.ts`, tests `field-ai-endpoint`.
- [x] Implementar endpoint `POST /api/admin/ai/field` en `plugin-ai` con auth Admin, resolución por path/action, validación, límites, streaming `delta`/`result`/`error`, cancelación y errores seguros. Evidencia: `packages/plugin-ai/src/plugin.ts` (`/admin/ai/field`), `packages/ai/src/{server/field-ai,field-ai/schema}.ts`, tests `field-ai-endpoint` y `plugin.test.ts`.
- [x] Tests: endpoint con auth/validación/scope/límites; built-in con `MockLanguageModel`; `run` que llama a API falsa y devuelve `replace`/`value`; tools con access control; cancelación; errores seguros. Evidencia: `packages/ai/tests/field-ai-endpoint.test.ts`.

## Fase 4 - Descriptor, UI común y aplicación al draft (R7, R9.4)

- [x] Añadir `ai?: FieldAiActionDescriptorMap` a `FormFieldMeta` y serializarlo desde `form-meta`/`client-field`. Evidencia: `packages/core/src/admin/{field-ai-meta,form-meta}.ts`, `packages/core/src/flexi/client-field.ts`, `packages/ai/tests/field-ai-config.test.ts`.
- [x] Crear puente genérico en `DocForm` (`getFieldAiSnapshot`, `applyFieldAiValue` con revisión y normalización por tipo, soporte localized) y exponerlo a la isla/componente. Evidencia: `packages/astro/src/lib/{admin-field-ai-bridge,admin-field-ai-client,admin-docform-bridge}.ts`, `DocForm.svelte` (`getDraftView`), `test/ai/field-ai-client.unit.spec.ts`.
- [x] Crear componente común de acciones IA (icono al final de la línea del label en `FieldWrapper`/`FieldRenderer`, menú, popover de input + Generar, estados loading/review/error, Aceptar/Descartar, i18n, a11y). Evidencia: `packages/astro/src/components/admin/FieldAI/FieldAiActions.svelte`, `FieldWrapper.svelte`, `packages/translations/src/languages/{en,es,ca,fr}.ts`, `test/astro/ssr/field-ai-actions.spec.ts`.
- [x] Excluir el icono de cabecera en `richText` (delegado a la spec hermana). Evidencia: `FieldWrapper.svelte` (`field.type !== 'richText'`), `FieldRenderer.svelte` (`ai={field.ai}`), `RichTextField.svelte`, `test/astro/ssr/field-ai-actions.spec.ts`.
- [x] Tests SSR/UI: icono en `title` y ausencia en `rich_body`; menú/popover; Aceptar aplica y Descartar no; conflicto por revisión; error de validación. Evidencia: `test/astro/ssr/field-ai-actions.spec.ts`, `test/ai/field-ai-client.unit.spec.ts`.

## Fase 5 - Fixture del template y cierre (R8, R9)

- [x] Configurar `ai` en `title` y `rich_body` de `templates/basic/src/collections/pages.ts` según R8.1. Evidencia: `templates/basic/src/collections/pages.ts`.
- [x] Verificar typecheck/build del template sin `AI_GATEWAY_API_KEY`. Evidencia: `pnpm --dir templates/basic typecheck` y `pnpm --dir templates/basic build` en verde.
- [x] Pasar suites de `ai`/`plugin-ai`/`astro`/template y actualizar `spec.md`/`plan.md`/`tasks.md`/`specs/README.md` con evidencia. Evidencia: suites en verde y documentos actualizados.

## Fase 6 - Integración inline richText

- [x] Depende de `specs/ai/richtext-editing/` Fase 4: controles inline del editor consumiendo el descriptor y el endpoint de esta spec. Evidencia: `packages/astro/src/lib/admin-richtext-inline.ts`, `packages/astro/src/components/admin/RichText/editor/RichTextEditorRuntime.svelte`, `packages/richtext/src/DragHandle.svelte`, `test/ai/field-ai-client.unit.spec.ts`, `test/astro/ssr/field-ai-actions.spec.ts`.
