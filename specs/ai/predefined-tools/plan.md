# Plan Predefined tools del asistente AI — contenido y UI Admin

Brechas frente al contrato de `spec.md` y enfoque de implementación. `specs/README.md` es la fuente de progreso.

- **Última actualización:** 2026-12-27
- **Estado:** ✅ Implementada y verificada (Fases 0–6, incluida 1b: widgets/instrucciones default y `modelOutput`; Fase 5: tools trash-aware `content_findTrash`/`content_count` con dos contadores/`content_restore`/`content_restoreMany`/`content_emptyTrash` y `permanent` en delete; Fase 6: integración `richtext-editing` con lectura estructurada, bloqueo de `admin_set_form_fields`, tool `admin_richtext_propose`, widget por defecto y `richTextSelection`).

## Estado actual

> **Implementación cerrada (2026-12-23):** todas las brechas G1–G9 están implementadas y verificadas; ver `tasks.md` y la evidencia en `specs/README.md`. Evidencia principal: `packages/ai/src/server/{content-tools,admin-tools,tool,widgets}.ts`, `packages/ai/tests/{content-tools,admin-tools,widgets,approvals}.test.ts`, `packages/ai-ui/src/tool-widgets.ts`, `packages/plugin-ai/src/plugin.ts`, `packages/astro/src/components/admin/AI/AdminChat.svelte`, `packages/astro/src/lib/admin-{docform-bridge,form-context,form-path}.ts`, `docs-flexicms/ai/predefined-tools.md`.

- `packages/ai/src/server/tool.ts` ya implementa `defineFlexiTool`, `resolveFlexiTools`, `isFlexiTool` y el runtime `{ flexicms, req, user, source }`; `createFlexiAgent` y `createChatHandler` resuelven tools por ejecución y por petición respectivamente (evidencia: `packages/ai/src/server/{tool,agent,chat-handler}.ts`, `packages/ai/tests/flexi-tool.test.ts`).
- `packages/ai/src/server/widgets.ts` ya envuelve tools `defineFlexiTool` y `Tool` con `withWidgetModelOutput`; `packages/plugin-ai/src/plugin.ts` normaliza `toolWidgets` contra `admin.tools` y compone instrucciones/`toModelOutput` (evidencia: `packages/ai/tests/widgets.test.ts`, `packages/plugin-ai/tests/plugin-responseInstructions.test.ts`).
- `packages/plugin-ai` solo acepta `tools` (ToolSet/AssistantToolSet) y `toolWidgets` con `{ component, instructions?, ... }` (nombre ambiguo que esta spec renombra a `responseInstructions`); no existen `contentTools` ni `adminTools`, ni validación de nombres built-in reservados.
- No existen widgets por defecto ni instrucciones por defecto para tools built-in: `@flexicms/ai-ui` solo tiene el registro de `toolWidgets` recibido por props y `ChatMessage` renderiza `<Widget>` o el chip genérico. No hay manifiesto compartido de instrucciones ni regla de omisión sin UI (hoy `plugin-ai` solo aplica `withWidgetModelOutput` al handler del chat, pero no hay built-ins que lo usen por defecto).
- `packages/ai-ui` tiene chat, Markdown y `toolWidgets` de resultado, pero **no** tiene puente de client tools, ejecución de tools en navegador ni UI de aprobaciones (`toolApproval`) en su versión actual simplificada. `AdminChat.svelte` no envía contexto de formulario/vista y `AdminChatDescriptor` solo lleva `endpoint` y `toolWidgets`.
- La Local API está completa (CRUD, access, locale, drafts, distinct, uploads, etc.) y es la dependencia natural de las tools `content_*`; el runtime de `defineFlexiTool` permite reutilizarlas en jobs (`packages/core/src/jobs/`).
- `templates/basic/flexicms.config.ts` usa solo `tools: { weather }` y `toolWidgets`; `specs/ai/` quedó sin contrato previo en el working tree actual, por lo que esta spec arranca como contrato aislado.

## Brechas frente al contrato

| # | Brecha | Requisitos | Estado |
| --- | --- | --- | --- |
| G1 | Tipos/defaults/validación de `contentTools` (`read`, `write`, `delete`, scopes) y colisiones de nombres built-in | R1, R5 | ✅ Implementado |
| G2 | Factorías y tools `content_*` de lectura con Local API, access y límites | R2, R6 | ✅ Implementado |
| G3 | Tools `content_*` de escritura/borrado con aprobación y bloqueo sin soporte de aprobación | R3, R6 | ✅ Implementado |
| G4 | Config/defaults/validación de `adminTools` plano y solo Admin | R4.1–R4.3 | ✅ Implementado |
| G5 | Puente cliente Admin: contexto de formulario/vista, client tools, `admin_read_form_fields`, `admin_set_form_fields`, `admin_read_view_context`, `admin_navigate`, `admin_open_preview` | R4.4–R4.8 | ✅ Implementado |
| G6 | Composición efectiva de ToolSet + validación de `toolWidgets` contra built-ins + resolución en chat/jobs | R5 | ✅ Implementado |
| G7 | Docs de usuario, ejemplo y compatibilidad de descriptor/host | R7 | ✅ Implementado |
| G8 | Cobertura de tests de configuración, tools, seguridad, client tools y aprobaciones | R8 | ✅ Implementado |
| G9 | Widgets por defecto en `@flexicms/ai-ui` (sin config/importMap), instrucciones por defecto en manifiesto compartido y `modelOutput` (`full` default vs `confirmation`) separado del `toModelOutput` propio de la tool; overrides de built-ins (`component`/`responseInstructions`/`modelOutput`/`false`), precedencia, fallback y omisión de la capa widget en jobs/servidor (sin tocar el `toModelOutput` de la tool) | R9, R5, R7 | ✅ Implementado |
| G10 | Tools trash-aware: metadata `trash` en describe, `content_findTrash`, dos contadores en count, `content_restore`/`content_restoreMany`/`content_emptyTrash`, `permanent` en delete, errores guiados de `deletedAt`, widgets y resúmenes de aprobación | R2.8, R3.2, R9.1 | ✅ Implementado (2026-12-27) |
| G11 | Localización multi-locale en Admin: `locales`/`defaultLocale` en contexto, lectura por locale/`valuesByLocale` y escritura atómica de varios locales en `admin_set_form_fields` | R4.9 | ✅ Implementado (2026-12-27) |
| G12 | Integración `richtext-editing`: lectura estructurada `richtext`, bloqueo/normalización de escritura richText, tool `admin_richtext_propose` con flag/widget, contexto `richTextSelection` e instrucciones | R4.1–R4.10, R9.1 | ✅ Implementado (2026-12-27) |

## Enfoque

### Configuración y defaults (G1, G4)

- Tipos en `packages/plugin-ai/src/plugin.ts` (o un módulo de tipos compartido si crece):
  - `ContentToolsOptions` y `AdminToolsOptions` con las formas de R1.2/R4.1; aceptar `false` para desactivar el bloque.
  - `AiAdminAssistantOptions.contentTools?` y `adminTools?`; exportar los tipos públicos.
- Resolver defaults en una función pura de normalización antes de construir el ToolSet:
  - `contentTools` omitido → `{ read: true, write: false, delete: false, collections: '*', globals: '*' }`; `false` → vacío; objeto → merge con defaults.
  - `adminTools` omitido → todos `true` (las claves implementadas); `false` → vacío; objeto → merge con defaults.
- Validación en el momento de aplicar el plugin sobre la configuración acumulada (`config.collections`/`config.globals`) para comprobar slugs; rechazar formas inválidas y `delete: true` con `write: false` con error `[flexicms:ai]`.
- Reservar los nombres `content_*` y `admin_*` en `tools` y validar colisiones con el ToolSet efectivo. La validación de `toolWidgets` debe ejecutarse después de calcular los nombres built-in habilitados (para aceptar widgets sobre built-ins y rechazar widgets de built-ins deshabilitadas).

### `contentTools` de lectura (G2)

- Crear factoría en `packages/ai/src/server/content-tools.ts` (p. ej. `createContentTools({ config, options })`) que:
  - Resuelve scopes `collections`/`globals` contra la config y expone los slugs permitidos.
  - Construye con `defineFlexiTool` las tools de R2.1 con `inputSchema` Zod (validación de `collection`/`slug` en scope; parámetros de `find` acotados).
  - En `execute`, usa `ctx.flexicms` con `overrideAccess: false`, `user: ctx.user`, `req: ctx.req`; pasa `draft`, `locale`, `fallbackLocale`, `select` y límites; devuelve objetos compactos.
  - Comparte constante de límites (`CONTENT_TOOL_LIMITS`) y errores seguros; `content_describe` filtra campos `hidden`/sin `access.read`.
- `@flexicms/ai/server` exporta las factorías/constantes; `plugin-ai` construye el ToolSet efectivo por asistente a partir de la config resuelta.
- `cierre` del bloque: demo mínima en `templates/basic` o tests con fake `flexicms` + tests con Local API real/fake de access.

### `adminTools` y puente cliente (G4, G5)

- Recuperar el contrato de **contexto de formulario/vista** entre `AdminChat` y el handler (tipos validados en servidor, límites de paths/campos/refs) y el protocolo de **client tools** en `ai-ui` (`onToolCall`/`addToolOutput` de AI SDK o equivalente).
- Definir `adminTools` como client tools (`tool()` sin `execute` servidor) y montar en cada petición solo las disponibles según contexto:
  - `admin_read_form_fields`: lectura de paths exactos del draft; metadatos + valor actual.
  - `admin_set_form_fields`: cambios en el draft local sin guardar; validación de paths/valores en el puente del formulario.
  - `admin_read_view_context`: vista/colección/global/documento/locale/filtros/dirty.
  - `admin_navigate`: rutas internas del Admin; dirty guard para no perder cambios.
  - `admin_open_preview`: usar `admin.preview`/Live Preview existentes; si no hay URL, error seguro.
- `AdminChatDescriptor`/host capability: anunciar soporte de client tools/contexto (campo compatible) y no anunciar `adminTools` si el host no lo soporta. Mantener compatibilidad con hosts actuales que solo conocen `endpoint`/`toolWidgets`.

### Widgets por defecto e instrucciones (G9)

- Crear en `@flexicms/ai-ui` los componentes de widget por defecto para `content_*` (lectura y, cuando se implementen, escritura/borrado) en `packages/ai-ui/src/components/tool-widgets/` y el registro `DEFAULT_TOOL_WIDGETS` en `packages/ai-ui/src/tool-widgets.ts`. Son SSR-safe, usan tokens `--fc-chat-*` y no importan `@flexicms/translations`; etiquetas opcionales vía host/ChatLabels.
- Crear un manifiesto sin Svelte en `@flexicms/ai` (p. ej. `PREDEFINED_TOOL_WIDGETS`/`DEFAULT_WIDGET_RESPONSE_INSTRUCTIONS`) con la instrucción por defecto específica de cada tool con widget (`content_find`, `content_count`, `content_describe`, `content_findByID`, `content_findGlobal`, `content_findDistinct`, y las de write/delete al implementarse). Las instrucciones asumen `modelOutput: 'full'`: guían a usar los datos sin reproducir la tabla/lista. Test de paridad de claves con `DEFAULT_TOOL_WIDGETS`.
- Resolución UI en `ChatPanel`/`ChatMessage`: `{ ...DEFAULT_TOOL_WIDGETS, ...overrides }`. `AdminChat` solo resuelve del descriptor los overrides custom con `importMap`; los defaults no viajan en el descriptor ni necesitan configuración. Un override cuya ruta no resuelve en `importMap` avisa y cae al default de la built-in (o al chip genérico si es una tool custom).
- Reglas de config `toolWidgets` (validación en `plugin-ai`):
  - Renombrar el campo `instructions` del widget a `responseInstructions` en tipos/helpers/tests/template (`buildWidgetResponseInstructions`, `DEFAULT_WIDGET_RESPONSE_INSTRUCTIONS`); rechazar el antiguo `instructions` dentro de `toolWidgets` con error de migración y documentar que aplica a la respuesta final del modelo, no a la ejecución de la tool.
  - Para built-in con widget por defecto, `{ component?, responseInstructions?, modelOutput? }`: `component` opcional; solo `responseInstructions`/`modelOutput` mantiene el widget por defecto.
  - Para tool custom sin widget por defecto, `component` obligatorio; `responseInstructions` opcional; `modelOutput` omitido equivale a `'full'`.
  - **`modelOutput` default `'full'`**: passthrough, no se envuelve la tool ni se toca su `toModelOutput`; si la tool tiene `toModelOutput`, el modelo recibe ese resultado; si no, el output original. El widget siempre recibe el output original.
  - **`modelOutput: 'confirmation'`**: solo en el chat con UI y con widget activo, `withWidgetModelOutput` sustituye el resultado que verá el modelo por la confirmación compacta (construida con la tool y la instrucción de widget) e ignora el `toModelOutput` propio de la tool en esa ruta. No se debe usar con instrucciones dependientes de datos.
  - `responseInstructions` es independiente: guía el system prompt y nunca corta/modifica datos.
  - `false` desactiva el widget/instrucción/confirmación, pero **no** desactiva el `toModelOutput` propio de la tool. El descriptor `admin.chat` añade `disabledToolWidgets?: string[]` (retrocompatible con `toolWidgets?: Record<string, string>` para overrides de componente) y `isCompatibleAdminChatDescriptor` lo valida; `responseInstructions`/`modelOutput` son server-side y no se serializan.
  - Cambiar `withWidgetModelOutput` para que solo envuelva tools con widget efectivo y `modelOutput === 'confirmation'`; con `full` se respeta el `Tool`/`defineFlexiTool` original (incluido su `toModelOutput`). `buildWidgetModelOutputText` se usa solo para confirmaciones.
- **Separación de capas:** el `toModelOutput` de la tool es contrato de AI SDK y se aplica siempre (chat, historial, jobs, widget activo/`full`, `toolWidgets: false`) salvo el override explícito `modelOutput: 'confirmation'` en el chat con UI. Los jobs/servidor no tienen capa de widget: no reciben instrucciones de widget ni confirmación, pero sí el `toModelOutput` propio de la tool o su output original.
- Tests de paridad, precedencia, override solo instrucciones/componente/`modelOutput`, `false` preservando `toModelOutput`, `full` respetando `toModelOutput` propio y raw si no existe, `confirmation` ignorando `toModelOutput` propio, ruta missing, `toModelOutput` en jobs sin instrucciones/confirmación, compilación SSR/cliente de los componentes default.

### Escritura/borrado y aprobaciones (G3)

- Antes de exponer `content_create`/`content_update`/`content_updateGlobal`/`content_delete`, implementar el flujo de aprobación de AI SDK (`toolApproval`/`needsApproval`) en `createFlexiAgent`/`createChatHandler` y la UI de aprobar/denegar en `ai-ui` (`approval-requested`/`approval-responded`).
- En la fase sin aprobaciones, `write: true`/`delete: true` deben fallar en validación con mensaje claro (no habilitar tools sin ejecutor/aprobación). `delete` permanece fuera por defecto y solo se activa con `delete: true` + `write: true`.
- Tests de que una tool de escritura no se ejecuta antes de aprobar y de que denegar devuelve el resultado de denegación al modelo.

### Composición y widgets (G6)

- El ToolSet efectivo se combina con `withWidgetModelOutput` una vez resueltas built-ins + `tools`; los nombres de widgets se validan contra el conjunto efectivo.
- En jobs, las factorías `contentTools` se resuelven con `createFlexiAgent({ tools, runtime: { flexicms, req, user, source: 'job' } })`; las `adminTools` no se exponen en jobs.

## Decisiones y pendientes de implementación

- Límites concretos (`limit` default/máximo, `depth`, `select`, número de paths/cambios) a fijar como constantes exportadas; la spec fija los límites principales (default 10 / máximo 25, depth 0–2) y deja los menores a la implementación.
- El campo de capacidad del descriptor (`toolExecution`/`clientTools` o bump de `apiVersion`) se decidirá al implementar el puente cliente; debe ser retrocompatible.
- `admin_navigate` con dirty guard: bloqueo/confirmación en el cliente, no navegación silenciosa.
- Los widgets por defecto son componentes genéricos de `@flexicms/ai-ui` (tabla/lista compacta, tarjeta documento, contador, lista de valores, resumen de mutación); cualquier presentación específica de negocio se hace con override en `toolWidgets`. Las etiquetas visibles se resolverán con el host/ChatLabels o datos, sin acoplar `ai-ui` a `@flexicms/translations`.
- El manifiesto de instrucciones por defecto se mantiene en `@flexicms/ai` y los componentes en `@flexicms/ai-ui`; el test de paridad evita que se desincronicen las claves.
- No se incluye `jobs_queue` ni `sendEmail` genérico en esta spec; si se necesitan, irán en una spec/plugin posterior.


