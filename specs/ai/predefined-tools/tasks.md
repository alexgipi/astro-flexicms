# Tasks Predefined tools del asistente AI — contenido y UI Admin

Checklist de ejecución. Ver `plan.md` para brechas/enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-12-27
- **Estado:** ✅ Implementada y verificada (Fases 0–6, incluida 1b: widgets/instrucciones default y `modelOutput`; Fase 5: tools trash-aware `content_findTrash`/`content_count` con dos contadores/`content_restore`/`content_restoreMany`/`content_emptyTrash` y `permanent` en delete; Fase 6: integración `richtext-editing` con lectura estructurada, bloqueo de `admin_set_form_fields`, `admin_richtext_propose`, widget por defecto y `richTextSelection`).

## Fase 0 — Contrato

- [x] Crear `specs/ai/predefined-tools/spec.md` con requisitos R1–R9 (incluidos widgets/instrucciones por defecto y su omisión sin UI), decisiones y fuera de alcance.
- [x] Crear `plan.md` y `tasks.md` con el estado de brechas y fases.
- [x] Registrar el área `ai` y esta spec en la tabla de `specs/README.md` (`93 specs en 25 áreas`).

## Fase 1 — `contentTools` read-only y configuración (R1, R2, R5, R6, R8)

- [x] Definir tipos `ContentToolsOptions`/defaults y `AiAdminAssistantOptions.contentTools` en `packages/plugin-ai/src/plugin.ts` (exportar tipos públicos).
- [x] Resolver defaults (`read: true`, `write: false`, `delete: false`, `collections: '*'`, `globals: '*'`) y validación de formas/valores; `false` desactiva el bloque.
- [x] Validar scopes `collections`/`globals` contra la configuración efectiva y rechazar slugs inexistentes o formas no válidas con `[flexicms:ai]`.
- [x] Reservar nombres `content_*`/`admin_*` y rechazar colisiones con `tools`.
- [x] Crear factoría `createContentTools`/constantes y límites en `packages/ai/src/server/content-tools.ts` (o módulo equivalente) y exportarla desde `@flexicms/ai/server`.
- [x] Implementar con `defineFlexiTool` las tools de lectura: `content_describe`, `content_find`, `content_findByID`, `content_findGlobal`, `content_count`, `content_findDistinct`.
- [x] Asegurar en cada operación `overrideAccess: false`, `user`, `req`, scope validado, `draft`/`locale`/`fallbackLocale` propagados, límites de `limit`/`depth`/paso y salida compacta.
- [x] `content_describe` filtra campos `hidden`/sin `access.read`; errores seguros sin stack/secretos.
- [x] Integrar las tools efectivas en `plugin-ai` y en el ToolSet del chat; validar `toolWidgets` contra tools built-in habilitadas + `tools`.
- [x] Tests unitarios de defaults/validación/scopes/colisiones y de las seis tools con fake/real Local API: access denegado, user/req, filtros, límites, borradores, errores.
- [x] Test de resolución en job con `runtime` (`source: 'job'`) y de que `modelOutput: 'full'` no envuelve las tools; el test de `confirmation`/`full` completo está en Fase 1b.

## Fase 1b — Widgets, `responseInstructions` y `modelOutput` (R9, R5, R7, R8)

- [x] Renombrar el campo de widget `instructions` → `responseInstructions` en tipos (`AiToolWidgetOptions`), helpers (`buildWidgetResponseInstructions`), validación, tests y template; rechazar `instructions` dentro de `toolWidgets` con error de migración que indique `responseInstructions`. Dejar claro que no aplica a la ejecución de la tool.
- [x] Crear manifiesto compartido sin Svelte en `@flexicms/ai` (`PREDEFINED_TOOL_WIDGETS`/`DEFAULT_WIDGET_RESPONSE_INSTRUCTIONS`) con instrucciones específicas por tool built-in con widget (`content_describe`, `content_find`, `content_findByID`, `content_findGlobal`, `content_count`, `content_findDistinct`, y write/delete al implementarse), asumiendo `modelOutput: 'full'` (usar datos para razonar sin reproducir la tabla/lista completa).
- [x] Crear en `@flexicms/ai-ui` los componentes SSR-safe de widget por defecto (`packages/ai-ui/src/components/tool-widgets/`) y el registro `DEFAULT_TOOL_WIDGETS` en `packages/ai-ui/src/tool-widgets.ts`, con tokens `--fc-chat-*` y sin `@flexicms/translations`.
- [x] Test de paridad entre claves con widget por defecto del manifiesto servidor y `DEFAULT_TOOL_WIDGETS` cliente.
- [x] Integrar en `ChatPanel`/`ChatMessage`: `resolvedToolWidgets = { ...DEFAULT_TOOL_WIDGETS, ...overrides }`; precedencia default → override → chip genérico; los defaults no se pasan por `importMap` ni se serializan en `admin.chat`.
- [x] Ampliar `toolWidgets` para built-ins habilitadas: `component` opcional si hay widget por defecto; solo `responseInstructions` mantiene el widget default y sustituye la instrucción; string/`{ component }` conserva la instrucción y `modelOutput` default; `{ component, responseInstructions }` sustituye ambas; custom sin default sigue exigiendo `component`.
- [x] Añadir `modelOutput?: 'full' | 'confirmation'` (default `'full'`) al widget config:
  - `'full'` = passthrough: no envolver la tool; respetar su `toModelOutput` propio o el output original si no existe.
  - `'confirmation'` = solo en chat con UI y widget activo, `withWidgetModelOutput` sustituye el resultado del modelo por confirmación compacta e ignora el `toModelOutput` propio en esa ruta; sin datos.
  - `responseInstructions` es independiente y nunca corta/modifica datos; documentar que `confirmation` no sirve con instrucciones dependientes de datos.
- [x] Hacer que `responseInstructions` y `modelOutput` sean server-side y no se serialicen en `admin.chat`; solo viajan overrides de componente y disabled.
- [x] Implementar `toolWidgets.<builtin>: false` para desactivar el widget por defecto (chip genérico, sin instrucción ni confirmación de widget, pero **sin desactivar el `toModelOutput` propio de la tool**); añadir `disabledToolWidgets?: string[]` al descriptor `admin.chat` de forma retrocompatible y validarlo en `isCompatibleAdminChatDescriptor`.
- [x] Resolver overrides custom de built-ins vía `importMap` (descubrimiento en `discoverComponents` ya existente); si la ruta no resuelve, warning y fallback al widget default de la built-in o al chip genérico si es custom.
- [x] Construir el conjunto efectivo de widgets (defaults de built-ins habilitadas ∪ overrides − `false`) solo en la ruta de chat con UI: render e instrucciones de system prompt; aplicar `withWidgetModelOutput` únicamente con `modelOutput: 'confirmation'`.
- [x] Garantizar la separación de capas fuera de la UI (jobs/servidor/`resolveFlexiTools`): no hay widget, ni instrucciones de widget, ni override `confirmation`; pero el `toModelOutput` propio de la tool sí se aplica siempre (o el output original si no existe). `adminTools` no existen fuera del puente.
- [x] Tests: precedencia, solo `responseInstructions`/`modelOutput`/`component`, `false` preservando `toModelOutput` propio, `full` respetando `toModelOutput` propio y raw si no existe, `confirmation` ignorando `toModelOutput` propio y sin datos, ruta missing, instrucciones distintas por tool, `responseInstructions` no altera el output, jobs/servidor con `toModelOutput` propio sin instrucciones/confirmación de widget, compilación SSR/cliente de widgets por defecto.

## Fase 2 — `adminTools` y puente cliente Admin (R4, R5, R6, R8)

- [x] Definir tipos planos `AdminToolsOptions` (`readFormFields`, `setFormFields`, `readViewContext`, `navigate`, `openPreview`) con defaults `true` en Admin y `false`/error en superficies no Admin.
- [x] Validar `adminTools: false`, flags individuales, claves desconocidas y capacidad del host; no anunciar tools si no hay puente/contexto.
- [x] Restaurar en `ai-ui`/`AdminChat` el protocolo de client tools (definiciones sin `execute` servidor, `onToolCall`/`addToolOutput`) y el contexto validado de formulario/vista (límites de paths/campos).
- [x] Implementar `admin_read_form_fields` (lectura de metadatos + valor del draft, solo lectura).
- [x] Implementar `admin_set_form_fields` (cambios 1–20 en draft local sin guardar ni publicar).
- [x] Implementar `admin_read_view_context` (vista/colección/global/documento/locale/filtros/dirty, solo lectura).
- [x] Implementar `admin_navigate` (rutas internas del Admin, validación de destino y dirty guard).
- [x] Implementar `admin_open_preview` usando `admin.preview`/Live Preview existentes; sin preview configurada devuelve error seguro.
- [x] Anunciar capacidad de client tools/contexto en el descriptor `admin.chat` de forma retrocompatible y no romper hosts sin soporte.
- [x] Tests de validación/defaults de `adminTools`, contexto de formulario/vista, lectura/escritura de draft sin persistir, navigate con dirty guard, preview y ausencia de tools sin puente.

## Fase 3 — `contentTools.write`/`delete` y aprobaciones (R3, R6, R8)

- [x] Implementar flujo de aprobación de usuario (`toolApproval`/`needsApproval`) en `createFlexiAgent`/`createChatHandler` y UI de aprobar/denegar en `ai-ui`.
- [x] Rechazar en validación `write: true`/`delete: true` mientras no exista soporte de aprobación (mensaje claro, sin habilitar tools peligrosas).
- [x] Implementar `content_create`, `content_update`, `content_updateGlobal` con `defineFlexiTool`, aprobación obligatoria y permisos/validaciones de Local API (`overrideAccess: false`, `user`, `req`).
- [x] Añadir `status: 'draft' | 'published'` a `content_update`/`content_updateGlobal` (solo con Drafts) para publicar el último snapshot draft o despublicar. *Evidencia: `content-tools.ts`, tests `content-tools.test.ts` y `test/ai/content-status.unit.spec.ts`.*
- [x] Implementar `content_delete` opt-in con `delete: true` + `write: true`, aprobación obligatoria, solo por `id` (sin bulk `where` en V1).
- [x] Tests de aprobar/denegar, no ejecución sin aprobación, access denegado, validación de datos y ausencia de borrado por defecto.

## Fase 4 — Documentación, ejemplo y cierre (R7, R8, R9)

- [x] Escribir `docs-flexicms/ai/predefined-tools.md`: configuración, defaults, tabla de tools, permisos/aprobaciones, límites, widgets e instrucciones por defecto, overrides (`component`/`responseInstructions`/`modelOutput`: `full` default vs `confirmation`/`false`), precedencia con el `toModelOutput` propio de la tool, cómo desactivar (`contentTools: false`, `adminTools: false`, `toolWidgets.<tool>: false`) y combinar con `tools`/`toolWidgets`; aclarar que widgets/instrucciones/confirmación no aplican en jobs/servidor sin UI pero el `toModelOutput` propio sí.
- [x] Actualizar `templates/basic/flexicms.config.ts` con comentarios de configuración de `contentTools`/`adminTools` y ejemplo/comentario de override de widget/instrucciones/`modelOutput` sin romper el ejemplo actual.
- [x] Añadir/ajustar script de test de la spec y ejecutar `pnpm run test:ai`, tests de core/Local API aplicables, `pnpm --filter @flexicms/{ai,ai-ui,plugin-ai,astro} typecheck` y `pnpm --filter flexicms-basic typecheck`.
- [x] Verificar que `admin.chat` mantiene compatibilidad con hosts sin client tools y que jobs usan tools de contenido con `runtime`.
- [x] Actualizar en el mismo commit `spec.md` (DoD), `plan.md`/`tasks.md` (Estado) y la tabla de `specs/README.md`.

## Fase 5 — Tools trash-aware (R2.8, R3.2, R9.1)

- [x] Core: `CountOptions`/`FindDistinctOptions` con `trash?` y filtro por defecto `deletedAt exists:false` (parity `find`); REST `GET /api/{col}/count?trash=true`; tests `test/core/integration/trash.int.spec.ts`.
- [x] `content_describe` expone `trash:true`; `content_count` devuelve `{ totalDocs, trashedDocs }` en colecciones con trash; `content_findTrash` (solo colecciones con trash, read access) lista la papelera.
- [x] `validateWhere`/`assertRealField` rechazan `deletedAt` con mensaje que redirige a `content_findTrash`/`content_count`; `content_find`/`findDistinct`/`findByID` excluyen papelera.
- [x] `content_delete`/`content_deleteMany` con `permanent?: boolean` (soft delete por defecto en colecciones con trash); `content_restore`, `content_restoreMany` y `content_emptyTrash` con aprobación bajo `delete: true`.
- [x] Widgets (`ContentCountWidget` con dos contadores, `ContentDescribeWidget` badge trash, `ContentFindWidget` título Trash, `ContentMutationWidget`/`ContentBatchWidget` restore/empty), manifiesto `PREDEFINED_TOOL_WIDGETS`, resúmenes de aprobación legibles y `flowInstructions` (regla f).
- [x] Tests: `packages/ai/tests/content-tools.test.ts` (bloque trash), `packages/ai-ui/tests/{tool-widgets,approval-summary,document-display,components}.test.ts`, integración real `test/ai/trash-tools.unit.spec.ts`; docs `docs-flexicms/ai/predefined-tools.md`.
- [x] Presentación legible: `content_describe` sin argumentos devuelve catálogo ligero sin campos; outputs de find/batch incluyen metadata de colección/labels (fuera de `toModelOutput`); widgets usan `useAsTitle`/`defaultColumns`, enlazan al documento en pestaña nueva y aprobaciones resuelven título/slug desde el historial (`collectApprovalDisplayIndex`). Evidencia: `document-display.test.ts`, `approval-summary.test.ts`, `components.test.ts`, `content-tools.test.ts`.
- [x] Localización multi-locale en Admin: `locales`/`defaultLocale` en contexto Admin e instrucciones; `admin_read_form_fields({ locale, allLocales })` con `valuesByLocale`; `admin_set_form_fields` con `locale` por cambio (draft activo o `draftsByLocale` con líneas base, snapshot atómico); `DocForm` expone `updateDraftPathForLocale`/`getFieldValuesByLocale`/`getAvailableLocales`; `AdminLayout` pasa locales; `content_describe.localization`. Evidencia: `test/ai/admin-client-tools.unit.spec.ts`, `packages/ai/tests/{admin-tools,content-tools}.test.ts`, typecheck astro/ai.

## Fase 6 — Integración `richtext-editing` (2026-12-27, coordinada con `../richtext-editing/`)

- [x] `admin_read_form_fields` ampliado con `richtext` estructurado (`revision`/`outline`/`markdown`, `richTextFormat`, `nodeRefs`), manteniendo `value`; evidencia `packages/astro/src/lib/admin-form-context.ts`, `packages/richtext/src/ai.ts`, tests.
- [x] `admin_set_form_fields` rechaza `richText` con editor montado y normaliza el fallback sin editor; evidencia `packages/astro/src/lib/admin-docform-bridge.ts`, `admin-form-context.ts`, `test/ai/admin-client-tools.unit.spec.ts`.
- [x] `admin_richtext_propose` (flag `proposeRichText` default `true`, schema, handler cliente con espera/abort/fallback, widget por defecto, instrucciones y `richTextSelection` en el contexto); evidencia `packages/ai/src/{admin-tools,server/admin-tools,tool-widget-instructions}.ts`, `packages/plugin-ai/src/plugin.ts`, `packages/astro/src/lib/admin-richtext-{bridge,operations,tool}.ts`, `packages/ai-ui/src/components/tool-widgets/RichTextProposalWidget.svelte`, tests `packages/{ai,ai-ui,plugin-ai}` y `test/ai/`.

