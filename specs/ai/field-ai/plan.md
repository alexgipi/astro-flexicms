# Plan Field AI - acciones de IA en campos del Admin

Brechas frente al contrato de `spec.md` y enfoque de implementación. `specs/README.md` es la fuente de progreso.

- **Última actualización:** 2026-12-27
- **Estado:** ✅ Implementada y verificada (Fases 1–6 completas: config global/campo y descriptor saneado, catálogo built-in, acciones custom prompt/`run`, contexto automático y resolver por campo, endpoint `/api/admin/ai/field` con streaming, UI común de campo, fixture `pages.ts` e inline richText; suites y build del template en verde)

## Estado actual

- `packages/plugin-ai/src/plugin.ts` configura el asistente Admin y ahora también `fieldAi` (validación, compilación y endpoint `/admin/ai/field`).
- `packages/core/src/flexi/client-field.ts`/`admin/form-meta.ts` conservan y exponen el descriptor saneado `FormFieldMeta.ai` sin serializar modelos, prompts, tools ni handlers.
- `packages/ai/src/field-ai/` contiene tipos, catálogo built-in, compilador de config, contexto automático/resolver y schemas; `packages/ai/src/server/field-ai.ts` implementa la ejecución server-side y el streaming SSE.
- `packages/astro/src/components/admin/FieldAI/FieldAiActions.svelte` + `FieldWrapper`/`FieldRenderer` implementan la UI común; `packages/astro/src/lib/admin-field-ai-{bridge,client}.ts` implementan el puente de draft y el runner del endpoint.
- `RichTextEditorRuntime.svelte` consume el descriptor y el endpoint para controles inline (bubble/handle/toolbar), streaming provisional y propuestas compartidas con el chat.
- `templates/basic/src/collections/pages.ts` tiene configuración `ai` de desarrollo en `title` y `rich_body`; el build funciona sin `AI_GATEWAY_API_KEY`.

## Brechas frente al contrato

| # | Brecha | Requisitos | Estado |
| --- | --- | --- | --- |
| G1 | Tipos/validación/defaults de `fieldAi` global (sin `context`), colisiones/reservados y compilación del descriptor por campo | R1, R9.1 | ✅ `packages/ai/src/field-ai/{types,actions,config}.ts`, tests `field-ai-config.test.ts` |
| G2 | `ai` en `FieldBase`, merge/precedencia global→campo, validación de acciones/inputs/scopes/context y soporte en campos anidados | R2 | ✅ augmentación `FieldBase.ai` en `packages/ai/src/index.ts`, `field-ai/config.ts`, `FormFieldMeta.ai` y `client-field.ts` |
| G3 | Catálogo built-in (`rewrite`…`ask`), aplicación por tipo, scopes, overrides y prompts por defecto | R3 | ✅ `packages/ai/src/field-ai/actions.ts`, tests `field-ai-config.test.ts` |
| G4 | Acciones custom: definición prompt/`run`, inputs declarativos, contexto de handler, resultado tipado, tools con runtime y streaming de prompts | R4, R6.4 | ✅ `packages/ai/src/server/field-ai.ts`, tests `field-ai-endpoint.test.ts` |
| G5 | Contexto automático por tipo (incluido `blocks`: config de bloques + valores simplificados) y `context` solo por campo con args tipo `FieldHookArgs` + `field`/`config`/`document`/`autoContext`; snapshot server-side | R5 | ✅ `packages/ai/src/field-ai/{context,schema}.ts`, tests `field-ai-context.test.ts` |
| G6 | Endpoint `/api/admin/ai/field` con auth Admin, validación, streaming `delta`/`result`/`error`, límites, cancelación y errores seguros | R6 | ✅ `packages/plugin-ai/src/plugin.ts`, `packages/ai/src/{server/field-ai,field-ai/schema}.ts`, tests `field-ai-endpoint.test.ts` |
| G7 | Descriptor cliente `FormFieldMeta.ai` saneado y UI común: icono al final del label, menú, popover de input + Generar, vista previa y Aceptar/Descartar aplicando al draft con control de revisión | R7 | ✅ `FieldAiActions.svelte` + `FieldWrapper.svelte` + `admin-field-ai-{bridge,client}.ts`, `test/astro/ssr/field-ai-actions.spec.ts`, `test/ai/field-ai-client.unit.spec.ts` |
| G8 | Fixture de desarrollo en `templates/basic/src/collections/pages.ts` (`title` y `rich_body`) y cobertura de tests (config, ejecución, contexto, UI) | R8, R9 | ✅ fixture en `pages.ts`; typecheck/build y suites en verde |
| G9 | Integración con richText (controles inline + propuestas) | `../richtext-editing/` R5 | ✅ `admin-richtext-inline.ts`, `RichTextEditorRuntime.svelte`, `DragHandle.svelte`, tests `field-ai-client`/`field-ai-actions` |

## Enfoque

### Configuración y compilación (G1, G2, G3)

- Tipos públicos en `packages/ai/src/field-ai/types.ts` y augmentación de `FieldBase.ai` en `@flexicms/ai`; `FormFieldMeta.ai` definido estructuralmente en `packages/core/src/admin/field-ai-meta.ts`.
- `compileFieldAiConfig` recorre colecciones/globals (contenedores, `array`, `blocks`, `richText.blocks`), valida formas claves/contexto/scopes/inputs/tools, resuelve modelo `field → action → global → assistant`, fusiona acciones built-in → global → campo y adjunta un descriptor whitelisted mediante un símbolo no enumerable. `sanitizeFields` preserva ese símbolo.
- Catálogo built-in en `field-ai/actions.ts`, con `translate` resolviendo sus opciones desde los locales de contenido de la config.

### Contexto (G5)

- `buildAutoFieldContext` construye por tipo; `blocks` usa la config real resuelta (`resolveBlocks`) y valores simplificados sin `_key`/props internas; `array`/`group`/`select`/`relationship` y `richText` (outline/markdown/selección del puente) incluidos.
- `resolveFieldContext` ejecuta `field.ai.context` (`false`, función o `{ mode, build }`), combina `extend`/`replace`, normaliza a JSON seguro y trunca con marca; el bloque para prompt se escapa y etiqueta como dato no confiable.

### Endpoint y ejecución (G4, G6)

- `plugin-ai` registra `POST /admin/ai/field` cuando hay campos con acciones compiladas; `createFieldAiHandler` exige sesión Admin, valida `target/fieldPath/actionId/mode/snapshot/input` con zod y límites, resuelve contra el registro compilado y ejecuta `run` (JSON directo) o `streamText` (SSE `delta`/`result`/`error`) con modelos/tools de servidor, `AbortSignal` y errores saneados.
- `FieldAiActionContext` recibe runtime `{ flexicms, req, user }`, `model`, `generate` y `context`; las tools usan `source: 'field-action'`.

### UI común y aplicación al draft (G7)

- `FieldAiActions.svelte` se pinta al final de la línea del label en `FieldWrapper` (también con `Label` custom), excluye `richText` y ofrece menú, popover de inputs, estados, preview antes/después, Aceptar/Descartar, cancelación y a11y; textos en `en/es/ca/fr`.
- `admin-field-ai-bridge.ts` implementa `getFieldAiSnapshot`/`applyFieldAiValue` sobre el puente de `DocForm` (con `getDraftView`), revisión por valor, normalización richText y validación por `validateFieldMeta`; `admin-field-ai-client.ts` ejecuta el endpoint (SSE/JSON) con `AbortController`.

### Fixture y verificación (G8)

- `title` tiene built-ins + `ask` + acción custom `seoTitle` con input `keywords` y `shorten: false`; `rich_body` tiene built-ins + instrucción propia.
- Evidencia: `packages/ai/tests/field-ai-{config,context,endpoint}.test.ts`, `packages/plugin-ai/tests/plugin.test.ts`, `test/ai/field-ai-client.unit.spec.ts`, `test/astro/ssr/field-ai-actions.spec.ts`, typechecks y build del template.
