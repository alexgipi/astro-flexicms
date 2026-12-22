# Tasks AI — Asistente de IA para administradores (Admin + web)

Checklist de ejecución. Ver `plan.md` para brechas/enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-12-22
- **Estado:** F0–F10 implementadas y verificadas (2026-12-22); F11–F12 pendientes (poda de historial y telemetría de uso, 2026-12-22).

## Fase 0 — Contrato y registro

- [x] Crear `specs/ai/spec.md`, `specs/ai/plan.md` y `specs/ai/tasks.md` con el contrato R1–R12, brechas G1–G12 y fases F1–F8.
- [x] Registrar el área `ai` en `specs/README.md` (tabla resumen y detalle) y actualizar el conteo de specs/áreas.
- [x] Documentar las decisiones cerradas: motor Vercel AI SDK, paquetes (`ai`, `ai-ui`, `plugin-ai`, `astro`), admin-only en dos superficies, historial/site al final, default cerrado del chat y camino manual público.

## Fase 1 — Base `@flexicms/ai` y `@flexicms/ai-ui`

- [x] Crear `packages/ai` (`@flexicms/ai`) con exports `"."` (isomorfo) y `"./server"`; añadir dependencia fijada de `ai` (sin providers ni Node en la entrada raíz).
- [x] Tipos del contrato en `@flexicms/ai`: `AdminChatDescriptor` (`apiVersion: 1`, `endpoint`, `suggestions?`), augmentación `AdminConfig.chat?`, `defineClientTool` (nombre/descripción/input Zod/scope), utilidades de scope/validación.
- [x] Base de `@flexicms/ai/server`: `defineTool` (envoltura de `tool()` del SDK con `scope` y metadatos de aprobación), `contentTools`, `createChatHandler`, validación de opciones de `aiPlugin` (firma/validación pendiente de `plugin-ai`).
- [x] Evolucionar `@flexicms/ai-ui`: dependencia `@ai-sdk/svelte`/`ai` (tipos), `ChatPanel`/primitivas sobre `UIMessage` y partes `text`/`tool-*`/aprobación con snippets; conservar tokens `--fc-chat-*`, estilos y comportamiento del composer ya prototipado.
- [x] Implementar `createFlexiChat` en `@flexicms/ai-ui` sobre `Chat` de `@ai-sdk/svelte`: `DefaultChatTransport`, `onToolCall` → handler del mapa (validación Zod, sync/async), `addToolOutput` (éxito/error), `sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithToolCalls`, estado reactivo y reanudación desde mensajes.
- [x] Tests: `packages/ai/tests/` (defineClientTool/scope/validación), `packages/ai-ui` (SSR/render de partes text/tool/aprobación, composer jsdom si aplica, `createFlexiChat` con transporte simulado) y script raíz `test:ai`.
- [x] Typecheck de core/astro/ai/ai-ui y build del template sin romper el prototipo actual.
- [x] Evidencia: `pnpm test:ai`, `pnpm --filter @flexicms/astro typecheck`, `pnpm --dir templates/basic typecheck` y build.

## Fase 2 — Configuración, plugin y shell del Admin

- [x] Crear `packages/plugin-ai` (`@flexicms/plugin-ai`) con `aiPlugin({ enabled?, assistants: { admin?, site? } })` y validación estructural/scope/límites/rutas con prefijo `[flexicms:plugin-ai]`.
- [x] Escribir `admin.chat` en el config efectivo solo si `assistants.admin` está habilitado y `ui !== false`; registrar endpoints sin colisiones; `enabled: false` devuelve el config intacto.
- [x] `AdminLayout.astro`: render condicional por `flexicmsConfig.admin?.chat` con `apiVersion === 1` y `currentUser`; por defecto chat **cerrado** sin cookie; grid a 2 columnas y sin isla/toggle cuando no hay descriptor.
- [x] `AdminChat.svelte`: conectar `createFlexiChat` al endpoint del descriptor y eliminar los mensajes demo; mantener `ChatToggle` (persistencia `CHAT_OPEN_KEY`) y estados accesibles (`aria-hidden`, `inert`, `visibility`).
- [x] Tests: unit de `aiPlugin` (opt-in, descriptor, scope inválido, colisiones, defaults); SSR de `AdminLayout` (3 columnas con descriptor, 2 sin él, default cerrado, cookie, móvil); endpoint de preferencias para `CHAT_OPEN_KEY`.
- [x] Evidencia: `pnpm test:ai` + `test/astro/ssr/admin-chat.spec.ts` (nuevo) + typechecks/build.

## Fase 3 — Runtime, endpoint y proveedor OpenAI

- [x] Implementar `createChatHandler` en `@flexicms/ai/server`: parseo/validación de body (`id`, `messages`, `context`), `convertToModelMessages`, `streamText` con `model`/`instructions`/`tools`, `stopWhen: isStepCount(maxSteps)`, `createUIMessageStreamResponse`/`toUIMessageStream`, `no-store`, `onError` enmascarado y `AbortSignal`.
- [x] Guard de sesión admin en el handler (reutilizando auth/sesión de FlexiCMS) y respuestas `401/403/400/404/429/503` coherentes; rate limit por usuario (`requestsPerMinute`) con almacén por defecto en proceso y punto de extensión.
- [x] Registrar `POST /api/admin/ai/chat` desde `aiPlugin` para `assistants.admin`; documentar/validar el uso de `openai('...')` con `OPENAI_API_KEY` en el entorno del consumidor.
- [x] Tests con modelo simulado del AI SDK: auth obligatoria, body inválido, límites, maxSteps, streaming de texto, cancelación, error de proveedor enmascarado y `no-store`; sin llamadas reales a proveedores.
- [x] Evidencia: `pnpm test:ai` + typechecks + build.

## Fase 4 — Tools de servidor, `contentTools` y aprobaciones

- [x] `defineTool` en `@flexicms/ai/server`: contexto `{ flexicms, req, user, toolCallId, abortSignal }`, Local API con `overrideAccess: false` por defecto, `requiresApproval` → `toolApproval` del SDK y `experimental_toolApprovalSecret` derivado de `config.secret`.
- [x] `contentTools({ collections, globals?, operations })`: generar el catálogo cerrado de R4.8 (`content_find`, `content_findByID`, `content_count`, `content_create`, `content_update`, `content_getGlobal`, `content_updateGlobal`; sin `delete`) con allowlist de colecciones/globals/operaciones, enums de slug, validación de `where`/campos/`sort`, `limit` default 10/máx 20, `depth` máx 2, `draft` solo con Versions y `locale`; `create`/`update`/`updateGlobal` con aprobación; `content_create` valida `data` completo.
- [x] Implementar `changes: [{ path, value }]` (no vacío, máx 50) para `content_update`/`content_updateGlobal` (R4.9): validar paths contra campos efectivos (rechazar desconocidos, vacíos, sistema, `join`/`ui`, índice dentro de `array`/`blocks`), leer el doc actual con `findByID`/`findGlobal` (`overrideAccess: false`, usuario/locale/draft), fusionar paths dentro de `group` con nombre conservando hermanos, reemplazar `array`/`blocks`/`richText` completos, tratar `null` como limpieza y omitidos como intactos, y llamar a `update`/`updateGlobal` con el patch resultante y `overrideAccess: false`; error de tool sin escritura si falta permiso de lectura/actualización o el path es inválido.
- [x] Truncado/redacción de resultados de tools (8.000 caracteres configurable) y errores de tool seguros (`redactToolErrors`/`onError`).
- [x] UI de aprobaciones: render de estados `approval-requested`/`approval-responded`/`output-denied` mediante snippets en `@flexicms/ai-ui` y llamada a `addToolApprovalResponse` desde `createFlexiChat`.
- [x] Tests: validación de scope/allowlist/args, ejecución respetando access/field access/hooks con usuario simulado, `content_update` con `changes` (campo top-level, `seo.title` fusionando grupo, `array`/`blocks` completos, `null`, omitido, path inválido, sin permiso de lectura, límite de 50), aprobación concedida/denegada y firma inválida rechazada, truncado/redacción y loop multi-paso con modelo simulado.
- [x] Evidencia: `pnpm test:ai` + typechecks + build.

## Fase 5 — Client tools y puente del formulario del Admin

- [x] `defineClientTool` operativo en config (metadata sin `execute` hacia el modelo) y handlers tipados en `createFlexiChat({ tools })`.
- [x] Flujo cliente: `onToolCall` → validación de args → handler → `addToolOutput` (éxito/error) → continuación automática; tool sin handler o args inválidos devuelven error controlado.
- [x] Implementar la client tool built-in `admin_set_form_fields({ changes })` (R4.10): solo perfil `admin`, `changes` no vacío (máx 50), paths validados contra el formulario, aplica cada `{ path, value }` llamando al `updateDraftPath` existente (sin duplicar lógica de paths), admite índices numéricos (`gallery.0.url`), limpia `fieldErrors`/`submittedErrors` y deja el formulario dirty sin guardar; error de tool si no hay puente activo o un path no es válido.
- [x] Puente `AdminChat` ↔ `DocForm`/`GlobalView` en `packages/astro/src/lib/admin-docform-bridge.ts` (o eventos `window` correlacionados): `DocForm` registra `updateDraftPath` al montar y lo desregistra al desmontar (mismo `updateDraftPath` del contexto `flexicms:updateDraftPath` que usan `FieldRenderer`/`BulkUploadForm`); `GlobalView` queda cubierto por montar `DocForm`; sin formulario montado la tool no se anuncia o devuelve error seguro.
- [x] Ejemplo de client tool custom (`set_theme_colors` o equivalente) con handler web que aplica DOM/tema (se completa en F6) para demostrar el mismo contrato con handlers distintos por host.
- [x] Tests: wrapper `Chat` con transporte simulado, handler sync/async/error, tool sin handler, puente de formulario (registro/limpieza, cambio de `draft` sin guardar, path con índice), `admin_set_form_fields` con cambios válidos/inválidos y sin formulario montado.
- [x] Evidencia: `pnpm test:ai` + `test/astro/ssr/admin-chat.spec.ts` + typechecks + build.

## Fase 6 — Superficie web `site`

- [x] `assistants.site` en `aiPlugin`: validación de scope, endpoint configurable (`/api/ai/chat` por defecto) y registro con guard de sesión admin de FlexiCMS (`401/403` sin sesión).
- [x] Endpoint `site` con `createChatHandler`: `no-store`, CSRF/Origin, límites por usuario y misma base AI SDK/tools; documentar puente de sesión/token firmado + CORS para sitio en otro origen y la regla de no renderizar el chat en HTML cacheado.
- [x] UI/ejemplo en `templates/basic` (o documentación de ejemplo): montar `ChatPanel`/widget de `@flexicms/ai-ui` + `createFlexiChat` solo con sesión admin, con labels/tokens propios y una client tool de ejemplo (`set_theme_colors`/editor visual) con su handler web.
- [x] Verificar que el launcher no aparece a visitantes ni en páginas estáticas/cacheadas; endpoint rechaza peticiones sin sesión y sin credenciales de admin.
- [x] Documentar Groq con `@ai-sdk/groq` (`GROQ_API_KEY`) y OpenAI (`@ai-sdk/openai`, `OPENAI_API_KEY`) como proveedores de ejemplo; cualquier otro proveedor AI SDK funciona pasando su instancia `model`.
- [x] Evidencia: `pnpm test:ai` (tests de auth/no-store/origen del endpoint site), SSR/UI si aplica, typecheck y build del template.

## Fase 7 — Historial y retención (última fase de producto)

- [x] Config `history` por asistente (`enabled`, `retentionDays`, `visibility: 'own'`) con default `enabled: false`; validación en `aiPlugin`.
- [x] Colecciones internas `flexicms_ai_conversations` y `flexicms_ai_messages` con `ensureSchema`, campos/índices de R9.2, ocultas de REST/Admin y registro en adaptadores/direct access si corresponde (patrón `flexicms_locks`/`flexicms_jobs`).
- [x] Persistencia por turno (`onFinish`/equivalente) de `UIMessage` (partes) con truncado/redacción, sin guardar reasoning/claves; turnos cancelados no se guardan como completados.
- [x] Endpoints autenticados de historial (`visibility: 'own'`): listar conversaciones propias, obtener mensajes propios, borrar conversación propia; `404/403` si no es del usuario; endpoint de chat con `id` carga el historial y reanuda `Chat` sin re-ejecutar tools.
- [x] Retención con job programado de `jobs-queue` (schedule) que elimina conversaciones/mensajes antiguos; borrado/anonimización al eliminar usuario documentado.
- [x] Tests: persistencia/reanudación con modelo simulado, aislamiento por usuario, no re-ejecución de tools al reabrir, idempotencia de `toolCallId`, expiración por retención y borrado.
- [x] Evidencia: `pnpm test:ai` (o `test:ai:history`), typechecks y build.

## Fase 8 — Documentación, ejemplo y cierre

- [x] Publicar `docs-flexicms/ai/` (overview, configuración/plugin, catálogo built-in `content_*` y semántica de `changes`/paths, tools de servidor/`contentTools`, client tools/`createFlexiChat` y `admin_set_form_fields`, superficie web, historial, seguridad y troubleshooting: keys/OAuth de proveedor, Groq/OpenAI, CORS/sesión, serverless/timeouts).
- [x] Actualizar `templates/basic` con configuración de ejemplo comentada/condicionada a API key y tool custom/client tool de muestra sin romper el build sin clave.
- [x] Completar i18n del Admin (`@flexicms/translations`) para textos nuevos de tools/aprobaciones/historial en `en`/`es`/`ca`/`fr`.
- [x] Ejecutar verificación final: `pnpm test:ai`, suite SSR relevante, `pnpm --filter @flexicms/core typecheck`, `@flexicms/astro typecheck`, `@flexicms/translations test`, `pnpm --dir templates/basic typecheck` y `build`.
- [x] Actualizar `specs/ai/spec.md` (DoD), `plan.md` y `tasks.md` (Estado y checklists) y `specs/README.md` (fila del área) en el mismo commit, con evidencia de cada fase.

## Fase 9 — Contexto de campo y referencias `@campo`

- [x] Ampliar `DocFormBridge` (`packages/astro/src/lib/admin-docform-bridge.ts`) con `getFields()` (paths efectivos con labels/tipos/localized/hasMany, misma notación que `updateDraftPath`, sin sistema/`join`/`ui`), `getFieldValue(path)`, `getActiveField()` (último campo editable enfocado) y `getRevision()`/`getFieldRevision(path)`; las escrituras de `applyFormFieldChanges` no avanzan la revisión de usuario y el desregistro limpia metadatos.
- [x] `DocForm.svelte`: registrar los nuevos métodos del puente a partir de los campos efectivos y el draft reactivo; seguimiento de foco de campos editables (`data-field-path`; el campo activo se conserva mientras el formulario siga montado y se limpia al desmontarlo) y contadores de revisión.
- [x] `@flexicms/ai`: tipos `AiFieldContext`/`AiFieldOption`/`AiBlockContext`/`AiFieldReference`; `AiChatContext` con `fields` (incluidos `options` de select/radio y `blocks` permitidos con sus campos)/`activeField`/`fieldRefs`; `AI_DEFAULTS` con `maxContextFields: 200`, `maxFieldRefs: 10`, `maxFieldRefChars: 2000`, `maxFieldOptions: 100`; helper `serializeAiFieldValue`.
- [x] `createChatHandler`: extender `validateContext` (forma estricta de `fields`/`options`/`blocks` recursiva con presupuesto total, opciones y profundidad máximos, `400` con claves/tipos inválidos o conteos excedidos, truncado de valores a `maxFieldRefChars`), admitir `formMounted` en el esquema y omitir `admin_set_form_fields` (definición y validación) cuando `context.formMounted === false`; `buildContextInstructions` incluye esquema compacto (con semántica de bloques permitidos/`blockType` y `options` exactas de select/radio) + valores referenciados como datos no confiables e instruye a usar `admin_set_form_fields` sin `content_findByID` cuando ya hay contexto.
- [x] `@flexicms/ai-ui`: menciones `@campo` inline en el `contenteditable` del composer (token no editable `span.fc-chat-mention` insertado en la posición del cursor sustituyendo `@query`, visible como `@Label` en el texto y en la burbuja enviada, eliminable con Backspace/Delete o clic), `onsend(text, references?)` con las referencias presentes, picker filtrable con teclado que hace scroll de la opción activa y `mentions.ts` (`detectMentionTrigger`); sin origen de menciones conserva el comportamiento actual; accesibilidad y tests.
- [x] `AdminChat.svelte`: `mentionItems` desde los campos del puente (label/path), resolución al enviar de `fields`/`fieldRefs` desde las menciones inline (valor actual del draft), `activeField` como fallback solo si no hay menciones; sin chips automáticos al inicio; instrucciones para responder solo sobre los campos mencionados.
- [x] Client tool built-in `admin_read_form_fields` (R13.6): definición `adminReadFormFieldsTool` en `@flexicms/ai` (`paths` 1–10), anuncio solo con formulario montado junto a `admin_set_form_fields`, handler en `AdminChat` con `readFormFieldContexts` sobre el puente (metadata + valor actual compactado, `notFound` para paths desconocidos), instrucciones para usarla en vez de `content_findByID`/`content_find` cuando se necesita un campo no referenciado, y tests.
- [x] Tests: puente ampliado (campos/paths/valores/foco/revisión), validación de contexto (válido, inválido, exceso, truncado), picker/chips de `ai-ui`, resolución al enviar con valor editado, omisión de `admin_set_form_fields`/`admin_read_form_fields` con `formMounted: false` y anuncio sin `context`.
- [x] Evidencia: `pnpm test:ai` (ai 37, ai-ui 19, plugin-ai 9, suite 19 incluidos `admin-chat.spec.ts` y `ai/`) + `pnpm --filter @flexicms/{ai,ai-ui,astro} typecheck` + `pnpm --filter @flexicms/translations test` (11) + `pnpm --dir templates/basic typecheck`.

## Fase 10 — Edición contextual, concurrencia y salidas mínimas

- [x] `content_find`, `content_findByID` y `content_getGlobal`: `depth` 0 por defecto (explícito 0–2 sigue disponible); actualizar descripciones de tools y tests.
- [x] Resultados hacia el modelo compactos: `toModelOutput` expuesto en `defineTool` y usado por `contentTools` (`content_find` compacta el envelope de paginación; `content_create`/`content_update`/`content_updateGlobal` devuelven `{ created|updated, collection|global, id? }`), sin romper la salida de ejecución/UI y respetando `toolResultMaxChars`; `admin_set_form_fields` devuelve solo `{ applied }` en éxito y `{ applied: 0, conflict: true, paths }` en conflicto, sin valores.
- [x] Instrucciones de contexto: no leer el documento completo para campos ya presentes en `fields`/`fieldRefs`; con formulario montado preferir `admin_set_form_fields` y no usar `content_update`/`content_create`/`content_updateGlobal` salvo cambio persistido explícito; sin formulario montado indicar que se usan `content_*` con aprobación.
- [x] Concurrencia en `applyFormFieldChanges`/puente: capturar revisión del draft al iniciar turno en `AdminChat`; al aplicar `changes` de la IA, si el usuario modificó un path objetivo durante el turno rechazar el lote completo atómicamente sin sobrescribir, devolviendo `{ applied: 0, conflict: true, paths }` sin valores; escrituras de IA no cuentan como edición de usuario; paths inválidos siguen rechazándose.
- [x] Canonicalización tras escritura IA (`formatAiFieldDraftValue` en el puente de `DocForm`): normaliza el campo top-level afectado con `formatDraftValue` para asignar ids/`_key` estables a filas nuevas de `blocks`/`array`/`richText` y evitar que `toBody()`/autosave cambie de huella en bucle; el valor de `blocks` enviado al modelo conserva `id` y omite `_key`, y las instrucciones piden preservar `id` de bloques existentes.
- [x] Snippet de `admin_set_form_fields` en el chat (paths aplicados/conflicto) con claves i18n `en`/`es`/`ca`/`fr` (`chatAppliedFields`, `chatFieldConflict`).
- [x] Tests: depth por defecto y explícito, salida mínima al modelo, conflicto concurrente (mismo path editado / otros paths editados / sin edición), atomicidad sin escrituras parciales, contexto de instrucciones.
- [x] Estilo de respuesta conciso y alcance (R5.8): `RESPONSE_STYLE_INSTRUCTIONS` siempre en el system prompt de `createChatHandler` (respuestas breves, confirmación de una frase tras tools sin volcar valores, no enumerar capacidades/tools/campos salvo petición, nunca acortar contenido pedido para campos, foco en administración FlexiCMS con redirección breve ante temas generales, idioma del usuario y sin emojis); test de prompt en `chat-handler.test.ts`.
- [x] Evidencia: `pnpm test:ai` (ai 40, ai-ui 19, plugin-ai 9, suite 22) + `pnpm --filter @flexicms/{ai,ai-ui,astro} typecheck` + `pnpm --filter @flexicms/translations test` (11) + `pnpm --dir templates/basic typecheck`.

## Fase 11 — Poda de historial en servidor

- [ ] `limits.maxHistoryChars` (default `AI_DEFAULTS.maxHistoryChars = 24000`) en `@flexicms/ai` (`resolveAiLimits`), validación en `aiPlugin` y `createChatHandler`.
- [ ] Poda determinista en `createChatHandler` antes de `convertToModelMessages`, aplicada tanto con `history.enabled` como sin él: conservar turno actual y último mensaje de usuario; conservar íntegras tool calls/resultados/aprobaciones pendientes de la última respuesta; sustituir resultados de tools de turnos completados antiguos por `[omitted tool result]` manteniendo pares tool-call/resultado; eliminar turnos antiguos completos como unidad; si un turno excede el presupuesto conservar al menos el último mensaje de usuario; no mutar historial persistido ni estado local.
- [ ] Documentar `maxHistoryChars` y la ausencia de summarización automática (diferida).
- [ ] Tests con modelo simulado capturando los mensajes recibidos: bajo presupuesto intacto, orden de poda, preservación de pares tool-call/resultado, aprobaciones pendientes, último mensaje de usuario, historial persistido intacto y validación del límite.
- [ ] Evidencia: `pnpm test:ai` (handler/historial) + typechecks.

## Fase 12 — Telemetría de uso, docs y cierre

- [ ] `onUsage?: (event: AiUsageEvent) => void | Promise<void>` en `createChatHandler` y en los perfiles `admin`/`site` de `aiPlugin`; `AiUsageEvent` con `surface`, `userId`, `conversationId?`, `status`, `inputTokens?`, `outputTokens?`, `totalTokens?`, `steps`, `toolCalls`, `modelMessageCount`, `prunedMessages`, `durationMs`; invocación única al finalizar/abortar/error con `try/catch` que nunca rompe el stream; sin contenido, prompts, inputs/outputs de tools, claves ni emails.
- [ ] Tests: evento emitido una vez con usage simulado, ausencia de campos prohibidos, callback que lanza no rompe la respuesta, estados `completed`/`aborted`/`error`, validación de tipo de `onUsage` en plugin/handler.
- [ ] Actualizar `docs-flexicms/ai/` (contexto de campo y referencias `@`, edición contextual/conflictos, `depth` 0, poda de historial/`maxHistoryChars`, `onUsage`, optimizaciones diferidas) y ejemplo mínimo de `onUsage` en `templates/basic` sin romper el build.
- [ ] Completar claves i18n del Admin (picker `@`, chips, conflicto, estados si aplica) en `en`/`es`/`ca`/`fr`.
- [ ] Ejecutar verificación final: `pnpm test:ai`, suites SSR/UI afectadas, typechecks de core/astro/ai/ai-ui/plugin-ai/translations/template y build del template.
- [ ] Actualizar `specs/ai/spec.md` (DoD F9–F12), `plan.md` y `tasks.md` (Estado y checklists) y `specs/README.md` (fila del área) en el mismo commit, con evidencia de cada fase.
