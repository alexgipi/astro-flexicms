# Spec AI — Asistente de IA para administradores (Admin + web)

- **Referencia:** `docs/` (Payload como inspiración conceptual de configuración/ergonomía, no implementación literal). El motor, proveedores, tools y streaming se apoyan en **Vercel AI SDK** (`ai` + `@ai-sdk/svelte` + paquetes de proveedor oficiales).
- **Ámbito:** asistentes de IA **solo para administradores autenticados** en dos superficies: `admin` (dentro del panel) y `site` (sobre la web del proyecto, modo staff). Incluye configuración opt-in vía `@flexicms/plugin-ai`, runtime `@flexicms/ai`, UI reutilizable `@flexicms/ai-ui`, integración del shell en `@flexicms/astro`, tools de servidor y cliente, permisos, y persistencia/historial opcional en colecciones internas. Sin chat público ni para usuarios finales.
- **Última actualización:** 2026-12-22
- **Estado:** F0–F10 implementadas y verificadas (2026-12-22); F11–F12 pendientes (poda de historial y telemetría de uso, 2026-12-22).
- **Dependencias:** Vercel AI SDK (`ai`, `@ai-sdk/svelte` y proveedores como `@ai-sdk/openai`/`@ai-sdk/groq`, instalados por el proyecto consumidor); specs relacionadas: [`../local-api/`](../local-api/), [`../access-control/`](../access-control/), [`../admin/locked-documents/`](../admin/locked-documents/), [`../versions/`](../versions/), [`../configuration/localization/`](../configuration/localization/), [`../plugins/`](../plugins/), [`../jobs-queue/`](../jobs-queue/), [`../i18n/`](../i18n/).

## Contexto y decisiones

1. **Solo administradores.** El chat es una herramienta interna de FlexiCMS. No existe chat anónimo ni chat para usuarios finales de la web. Las dos superficies comparten identidad (sesión de admin de FlexiCMS) y motor, pero difieren en contexto, perfil de tools, system prompt y handlers de cliente:
   - `admin`: chat dentro de `/admin`, con contexto de colección/documento/locale y tools que operan sobre la Local API.
   - `site`: chat montado sobre la web del proyecto, visible solo con sesión de admin (modo staff/editor visual); sus client tools actúan sobre el DOM/estado visual y sus server tools sobre contenido permitido.
2. **Motor sobre Vercel AI SDK.** No se construye un protocolo de eventos, un loop de agentes ni adaptadores de proveedor propios. Se usa `ai` (`streamText`, `tool`, `stopWhen`/`isStepCount`, `convertToModelMessages`, `createUIMessageStreamResponse`/`toUIMessageStream`, `UIMessage`) y `@ai-sdk/svelte` (`Chat`) como capa de streaming/tool-calling/UI. FlexiCMS aporta la fachada (`@flexicms/ai`), la autenticación/permisos, las tools con contexto y scope, la configuración opt-in, el shell del Admin, la UI reutilizable, el historial y las aprobaciones firmadas.
3. **Proveedores sin adaptadores FlexiCMS.** Cada asistente recibe una instancia de modelo del AI SDK (`model: openai('...')`, `model: groq('...')`, Gateway, compatible OpenAI, etc.). El proyecto consumidor instala el paquete del proveedor y gestiona su API key por entorno (`OPENAI_API_KEY`, `GROQ_API_KEY`, …). FlexiCMS no mantiene adaptadores propios ni guarda claves en la config efectiva. Versión mayor de `ai`/`@ai-sdk/svelte` fijada y aislada tras `@flexicms/ai`.
4. **Frontera de paquetes:**
   - `@flexicms/ai`: isomorfo (tipos, `defineClientTool`, contratos de tools, descriptor) + subpath `@flexicms/ai/server` (solo servidor: `defineTool`, `contentTools`, `createChatHandler`, validación). Sin Svelte ni providers en la entrada raíz.
   - `@flexicms/ai-ui`: componentes Svelte 5 reutilizables (primitivas + `ChatPanel`) y binding de navegador `createFlexiChat` sobre `Chat` de `@ai-sdk/svelte`; tokens `--fc-chat-*`; sin lógica de servidor, tema del Admin ni i18n acoplado.
   - `@flexicms/plugin-ai`: `aiPlugin(options)` (transformación de config), validación, descriptor `admin.chat`, registro de endpoints, historial si está habilitado. Sin componentes Svelte.
   - `@flexicms/astro`: UI del chat del Admin, mapeo de tokens al tema, toggle y render condicional; importa `@flexicms/ai-ui` y tipos, nunca `plugin-ai` en runtime.
5. **Configuración opt-in vía plugin.** `aiPlugin({ assistants: { admin, site } })` vive en `plugins` de `flexicms.config.ts`. Sin plugin (o con `enabled: false`, o sin asistente configurado) la config efectiva no cambia y no hay UI ni endpoints. El plugin escribe en el config efectivo un descriptor **serializable y versionado** `admin.chat: { apiVersion: 1, endpoint, suggestions? }` y registra el endpoint; nunca mete functions, tools, instrucciones ni claves en el descriptor. `packages/astro` solo comprueba la presencia/versión de `flexicmsConfig.admin?.chat` para renderizar.
6. **Camino manual soportado.** El contrato de bajo nivel (`admin.chat` + `createChatHandler` + `config.endpoints`) se documenta como API pública: se puede montar el chat sin plugin. El plugin es la vía recomendada (coherencia, validación, defaults, historia). El descriptor y el protocolo de mensajes están versionados (`apiVersion: 1`, versión mayor del AI SDK).
7. **Tools de servidor y de cliente.** Las tools son código del proyecto, nunca creadas desde la UI del Admin.
   - Servidor: `defineTool` envuelve `tool()` del AI SDK y añade `scope: 'admin' | 'site'`, input Zod y `execute({ input, flexicms, user, req, ... })` con la Local API ligada a la sesión y `overrideAccess: false` por defecto. `contentTools({ collections, globals, operations })` genera tools CRUD acotadas por allowlist, sin `delete` en V1; escrituras con aprobación (`toolApproval`).
   - Cliente: `defineClientTool({ name, description, input, scope })` como contrato compartido (isomorfo); el servidor solo envía la definición al modelo. El host registra handlers en `createFlexiChat`; el `Chat` del AI SDK los ejecuta vía `onToolCall` + `addToolOutput` y continúa con `sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithToolCalls`. Un mismo nombre de tool puede tener handlers distintos en Admin (mutar estado del formulario) y web (aplicar DOM/editor visual); si falta handler o falla, el resultado de error vuelve al modelo.
   - El `scope` se valida en tipos y en runtime: una tool `admin` en `assistants.site` (o viceversa) es error de configuración.
8. **Transporte y estado de conversación.** Los endpoints propios (`POST /api/admin/ai/chat` para `admin`; `POST /api/ai/chat` configurable para `site`) usan streaming de AI SDK (`UIMessage` stream) con `Request → Response`. No se usan Astro Actions (no permiten streaming nativo: sus handlers devuelven datos serializables, no `Response`). El servidor es la autoridad de autenticación, permisos, límites, conversación y aprobaciones; no confía en el historial ni en aprobaciones fabricadas por el cliente (se firma con secreto derivado de `config.secret` / `experimental_toolApprovalSecret`).
9. **Auth única y caché.** Ambas superficies exigen sesión de admin. En la web, el chat solo se muestra si hay sesión de admin y nunca se renderiza en HTML cacheado/compartido; si el sitio está en otro origen/despliegue, se documenta el puente de sesión/token admin firmado con CORS y credenciales. Respuestas de chat e historial siempre `no-store`.
10. **Shell del Admin.** Tres columnas en `.admin-shell`: `.admin-shell-sidebar`, `.admin-shell-content`, `.admin-shell-chat`, con variables `--admin-sidebar-width`/`--admin-chat-width` y `--admin-sidebar-current-width`/`--admin-chat-current-width`, clases `template-default--nav-open`/`template-default--chat-open`. Toggle en el header, cookie `flexicms-admin-chat-open` persistida vía `/api/admin/preferences` (mismo patrón que `NAV_OPEN_KEY`). **Default cerrado** si no hay cookie. En móvil (`<= 720px`) el chat es un panel fijo deslizante por la derecha. El prototipo actual (render incondicional, abierto por defecto, mensajes demo) se reconcilia en F2.
11. **UI reutilizable.** `@flexicms/ai-ui` no asume tema, idioma ni config del Admin. Etiquetas por props; en el Admin se alimentan de `@flexicms/translations` (`en`/`es`/`ca`/`fr`). Tema por tokens CSS `--fc-chat-*` con fallbacks y `styles.css` opcional; el wrapper del Admin los mapea a `--admin-*`/`--theme-*`. El composer `contenteditable` crece con el texto y aplica guardas de texto plano/IME/altura/accesibilidad. La UI consume mensajes/partes del AI SDK (`UIMessage`: `text`, `tool-*`, estados de aprobación) con snippets para renderizar tools y aprobaciones.
12. **Historial al final y opt-in.** La persistencia de conversaciones se implementa en la última fase de producto (F7), con `history.enabled` desactivado por defecto. Cuando se activa, se guardan `UIMessage` por turno en colecciones internas, se puede listar/reabrir/borrar el historial propio y se limpia por retención con un job programado (`jobs-queue`). Reabrir es solo lectura: nunca re-ejecuta tools. Guardar referencias de contexto, no copias de documentos; truncar/redactar resultados de tools.
13. **Contrato de modelo.** Cada asistente declara `model` (instancia del AI SDK), `instructions?`, `tools?`, `limits?` (`maxSteps`, `requestsPerMinute`, `maxInputChars`), `history?` y, para `admin`, `ui?`. Defaults propuestos: `maxSteps: 6`, `requestsPerMinute: 20`, `maxInputChars: 4000`; resultados de tool truncados a 8.000 caracteres antes del modelo/persistencia. `history.retentionDays` default 90 y `visibility: 'own'`.
14. **Catálogo built-in V1 y edición por paths.** Sin `contentTools` no hay ninguna tool activa. `contentTools` genera el catálogo acotado `content_*` (lectura/escritura por allowlist, aprobación en escrituras, sin `delete`), y `admin_set_form_fields` es la única client tool built-in de FlexiCMS (solo Admin, solo con formulario montado). `content_update`/`content_updateGlobal` usan `changes: [{ path, value }]` y hacen el merge de grupos en la capa de tools porque la Local API **no** acepta paths (su `update` es patch parcial top-level y reemplaza los `group` con nombre completos). `admin_set_form_fields` reutiliza el `updateDraftPath` que ya existe en `DocForm.svelte` (contexto `flexicms:updateDraftPath`), sin duplicar lógica de paths ni persistir.
15. **Asistente contextual, no agente que descubre el CMS (F9–F12).** El Admin ya conoce la colección/global, el documento, el esquema de campos, el formulario montado y qué campo está enfocado. Ese contexto se envía de forma compacta y estructurada en la petición en lugar de obligar al modelo a encadenar lecturas con `content_findByID`/`content_find` (que devuelven el documento entero o hidratan relaciones). El contexto de ejecución del servidor (`req.flexicms`, `user`, sesión, permisos, tenant) sigue sin depender del cliente; el estado del formulario solo puede llegar al servidor como datos de contexto adjuntos al body (el servidor no lee el store de Svelte) o mediante client tools.
16. **Menos tools, más contexto.** No se crea una tool por verbo o variación de intención (`rewriteField`, `improveField`, `summarizeField`, `translateField`, …): se mantiene el catálogo cerrado `content_*` + `admin_set_form_fields`, y la edición de un campo del formulario se resuelve con el contexto de campo + `admin_set_form_fields` (un solo `fieldPath` o varios `changes`). La clasificación ligera de intención en cliente queda diferida hasta tener métricas reales (R16).
17. **Datos del formulario: borrador actual, referencias resueltas al enviar y sin sobrescritura silenciosa.** Las referencias `@campo` y el campo activo apuntan a paths del formulario y su valor se resuelve desde el draft en el momento de enviar el mensaje (no es una copia fija de la conversación). La edición de la IA se aplica solo al draft (sin guardar) y, si el usuario modificó un campo objetivo mientras el turno estaba en curso, la tool no lo sobrescribe y devuelve un conflicto seguro (R14).
18. **Presupuesto y poda en servidor.** El historial persistido sigue siendo la fuente de verdad para reanudar; antes de llamar al modelo, el servidor poda los mensajes según un presupuesto de caracteres (`limits.maxHistoryChars`) conservando el turno actual, los pares tool-call/tool-result y las aprobaciones pendientes. La summarización automática de conversaciones largas, el prompt caching afinado, el model routing y las tools dinámicas por pantalla más allá de omitir `admin_set_form_fields` sin formulario quedan diferidos (R15).
19. **Medir antes de optimizar más.** `createChatHandler` expone `usage` del AI SDK (tokens de entrada/salida, pasos, tools, mensajes podados) mediante un callback opcional `onUsage`, sin contenido ni secretos, para poder decidir después caché/routing/clasificación con datos reales (R16).

## Requisitos

### R1 — Alcance, superficies y audiencia

- **R1.1** El chat solo está disponible para usuarios con sesión de administrador de FlexiCMS. No existe modo anónimo ni chat para usuarios finales del sitio.
- **R1.2** Dos superficies comparten motor y UI: `admin` (panel `/admin`) y `site` (web del proyecto en modo staff). Cada una tiene su perfil de asistente (`assistants.admin`, `assistants.site`), su endpoint y su catálogo de tools/handlers.
- **R1.3** `site` exige sesión de admin de FlexiCMS; para visitantes no autenticados no se monta UI ni el endpoint responde con datos. El endpoint debe rechazar con `401`/`403` cualquier petición sin sesión admin válida.
- **R1.4** Cada tool se ejecuta con el usuario admin de la sesión: los permisos, field access, hooks, validación, locks y drafts/versions de FlexiCMS se respetan igual que en cualquier operación del Admin.
- **R1.5** La superficie `site` no introduce cuentas de usuario del sitio, consentimiento de visitantes ni historial público en V1.

### R2 — Paquetes y fronteras

- **R2.1** `@flexicms/ai`: entrada isomorfa (segura para navegador) con tipos de descriptor, contratos de tools (`defineClientTool`, schemas) y utilidades compartidas; subpath `@flexicms/ai/server` (solo servidor) con `defineTool`, `contentTools`, `createChatHandler` y validación de configuración/scope. La entrada raíz no importa `streamText`, providers ni APIs de Node.
- **R2.2** `@flexicms/ai-ui`: paquete Svelte 5 (peer dependency `svelte ^5`) con primitivas y `ChatPanel`; exporta `createFlexiChat` (binding sobre `Chat` de `@ai-sdk/svelte`) y `styles.css` opcional. No depende de `@flexicms/astro`, `@flexicms/plugin-ai`, `@flexicms/translations` ni del tema del Admin.
- **R2.3** `@flexicms/plugin-ai`: plugin de configuración (`aiPlugin`) que valida opciones, escribe el descriptor `admin.chat`, registra endpoints y, si `history.enabled`, crea/declara las colecciones internas y el job de retención. No contiene componentes Svelte.
- **R2.4** `@flexicms/astro`: integra la UI del chat en el shell del Admin e importa `@flexicms/ai-ui`; añade `@flexicms/ai-ui` a `ssr.noExternal` de Vite para que dev SSR procese `.svelte`/runes del paquete workspace (mismo motivo que `@flexicms/live-preview`).
- **R2.5** El paquete de proveedor (`@ai-sdk/openai`, `@ai-sdk/groq`, etc.) lo instala el proyecto consumidor y solo se usa en servidor a través de la instancia `model` de la config. `@flexicms/ai` no reexporta providers ni claves.
- **R2.6** Versión mayor de `ai` y `@ai-sdk/svelte` fijada en `package.json`; los tipos internos del SDK no se filtran a toda la API pública de FlexiCMS (fachada en `@flexicms/ai`).

### R3 — Configuración, plugin y descriptor

- **R3.1** `aiPlugin(options: AiPluginOptions): FlexiCmsPlugin` se registra en `plugins` de `defineConfig`. Opciones:

```ts
aiPlugin({
  enabled?: boolean,
  assistants: {
    admin?: {
      model: LanguageModel,          // instancia del AI SDK: openai('...'), groq('...'), ...
      instructions?: string,
      tools?: AiToolDefinition[],
      limits?: { maxSteps?: number; requestsPerMinute?: number; maxInputChars?: number },
      history?: { enabled?: boolean; retentionDays?: number; visibility?: 'own' },
      ui?: { suggestions?: string[] },
    },
    site?: {
      model: LanguageModel,
      instructions?: string,
      tools?: AiToolDefinition[],
      limits?: { maxSteps?: number; requestsPerMinute?: number; maxInputChars?: number },
      history?: { enabled?: boolean; retentionDays?: number; visibility?: 'own' },
    },
  },
})
```

- **R3.2** Opt-in: con `enabled: false` o sin asistentes el plugin devuelve el config intacto. Las claves de proveedor salen del entorno del paquete del SDK (`OPENAI_API_KEY`, `GROQ_API_KEY`, …) y nunca se escriben en `flexicms.config.ts` ni en el descriptor. Si falta la clave, el endpoint responde un error controlado y enmascarado (p. ej. `503`) sin romper el arranque; la config del template puede condicionar `aiPlugin` a la variable de entorno.
- **R3.3** El plugin añade `AdminConfig.chat?: AdminChatDescriptor` al config efectivo (tipo declarado por augmentación desde `@flexicms/ai`): `{ apiVersion: 1; endpoint: string; suggestions?: string[] }`. Solo se añade si `assistants.admin` está habilitado y `ui` no está deshabilitada. El descriptor es serializable y contiene solo datos de presentación/endpoint; nada de proveedor, modelo, tools, prompts ni secretos.
- **R3.4** El plugin registra los endpoints del perfil configurado (R5.6) mediante `config.endpoints` y valida colisiones de ruta con los endpoints existentes (patrón `plugin-stripe`).
- **R3.5** Validación en la aplicación del plugin: forma de opciones, al menos un asistente si `enabled !== false`, `model` presente, límites numéricos positivos, nombres de tools válidos y únicos por perfil, `scope` compatible con el perfil (`admin` solo en `assistants.admin`, `site` solo en `assistants.site`), y rutas de endpoint válidas. Errores con prefijo `[flexicms:plugin-ai]`.
- **R3.6** Camino manual público: `admin.chat` (descriptor) + `createChatHandler(...)` + `config.endpoints` permiten montar el chat sin `aiPlugin`. `createChatHandler` aplica por defecto el guard de sesión admin, validación de body, límites y respuestas `no-store`; el descriptor y `createChatHandler` se documentan como contrato de bajo nivel versionado. El mismatch de `apiVersion` en la UI produce un estado controlado (no renderiza o muestra aviso), no una excepción sin capturar.
- **R3.7** La UI del Admin solo se renderiza si existe `flexicmsConfig.admin?.chat` y hay `currentUser`; sin descriptor no se emite la isla ni se descarga su JS en el navegador.

### R4 — Tools de servidor, tools de cliente y contenido

- **R4.1** `defineTool({ name, description, input, scope, requiresApproval?, execute })` envuelve `tool()` del AI SDK. `input` es un schema Zod convertido a JSON schema para el modelo; `execute` recibe `{ input, toolCallId, flexicms, req, user, abortSignal }` y su resultado vuelve al modelo (truncado/redactado según límites).
- **R4.2** `flexicms`/`req.flexicms` dentro de `execute` están ligados al usuario de la sesión y usan la Local API con `overrideAccess: false` por defecto. Cualquier bypass explícito debe ser intencional, visible en código y documentado; las tools de FlexiCMS no lo usan. Se respetan hooks, validación, field access, locks, drafts/versions y `locale`.
- **R4.3** `contentTools({ collections, globals?, operations })` es la única familia built-in de servidor y exige allowlist explícita de colecciones/globals y operaciones (`find`, `findByID`, `count`, `create`, `update`, `getGlobal`, `updateGlobal`). Instalar `aiPlugin` sin `contentTools` no activa ninguna tool. `delete` no existe en V1. `create`/`update`/`updateGlobal` se marcan con aprobación obligatoria y respetan validación, hooks, access, locks y drafts/versions. Los argumentos se validan contra el schema de cada colección/global: `where` solo con campos/operadores permitidos, `limit` default 10 y máximo 20, `depth` default 0 y máximo 2 (las relaciones solo se hidratan si se piden explícitamente; R13.4), `sort` acotado, `draft` solo con Versions activo, `locale` según localización. No se aceptan campos de sistema (`id`, `createdAt`, `updatedAt`, `deletedAt`, `_status`) ni `join`/`ui`.
- **R4.4** `defineClientTool({ name, description, input, scope })` es isomorfo: no tiene `execute` en servidor. El servidor incluye su definición en `tools` (sin `execute`) para que el modelo pueda pedirla; el host registra el handler por nombre en `createFlexiChat({ tools })`.
- **R4.5** En el cliente, `createFlexiChat` conecta `onToolCall` de `Chat` con el mapa de handlers: valida `args` con el schema, ejecuta el handler (sync/async) y llama a `addToolOutput` con el resultado; si falta handler o falla, envía un resultado de error controlado (`state: 'output-error'`, texto seguro) para que el loop continúe. Usa `sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithToolCalls`. Mismo nombre de tool puede tener handlers distintos por host/superficie.
- **R4.6** `scope` se comprueba en compilación y runtime; perfiles no pueden mezclar. Una tool desconocida/no permitida o args inválidos no ejecuta `execute` y produce error de tool seguro.
- **R4.7** Tools con `requiresApproval` se configuran con `toolApproval` del AI SDK (`user-approval`); los estados de aprobación se muestran en la UI y la aprobación del servidor se firma con un secreto derivado de `config.secret` (`experimental_toolApprovalSecret`), de modo que un cliente no puede fabricar aprobaciones. Denegar una tool devuelve `output-denied`/equivalente y no ejecuta efectos.
- **R4.8** **Catálogo built-in de servidor (V1).** `contentTools` genera las siguientes tools con nombres y argumentos estables (los campos entre `?` son opcionales):

| Tool | Argumentos | Tipo | Aprobación |
| --- | --- | --- | --- |
| `content_find` | `{ collection, where?, sort?, limit?, page?, depth?, locale?, draft? }` | Lectura | No |
| `content_findByID` | `{ collection, id, depth?, locale?, draft? }` | Lectura | No |
| `content_count` | `{ collection, where?, locale?, draft? }` | Lectura | No |
| `content_create` | `{ collection, data, locale?, draft? }` | Escritura | Sí (`toolApproval` firmado) |
| `content_update` | `{ collection, id, changes, locale?, draft? }` | Escritura | Sí (`toolApproval` firmado) |
| `content_getGlobal` | `{ global, depth?, locale?, draft? }` | Lectura | No |
| `content_updateGlobal` | `{ global, changes, locale?, draft? }` | Escritura | Sí (`toolApproval` firmado) |

  `collection`/`global` son enums con los slugs de la allowlist; `data` de `content_create` es el objeto completo validado por la Local API; `changes` se define en R4.9. Cada tool usa la Local API con el usuario de la sesión (`overrideAccess: false`) y el resultado se trunca a 8.000 caracteres antes de volver al modelo.
- **R4.9** **Semántica de `changes` (edición parcial por paths).**
  - `changes: Array<{ path: string; value: unknown }>` es la forma común para `content_update`, `content_updateGlobal` y `admin_set_form_fields`; debe ser una lista no vacía (máximo 50 cambios por llamada).
  - `path` es punteado sobre campos efectivos: `title`, `seo.title`; los layouts transparentes (`row`, `collapsible`, `tabs` sin nombre, `group` sin nombre) no aparecen en el path; un `group` con nombre o tab con nombre sí (`seo.title`). Los segmentos se validan contra el árbol de campos de la colección/global; paths desconocidos, vacíos o sobre campos de sistema (`id`, `createdAt`, `updatedAt`, `deletedAt`, `_status`) o `join`/`ui` producen error de tool sin escribir.
  - En las tools de servidor, un path dentro de un `group` con nombre **fusiona** con el grupo existente del documento actual (no reemplaza ni borra los subcampos no mencionados). `array`, `blocks` y `richText` se reemplazan completos cuando el path apunta al campo contenedor; indexar dentro de arrays/blocks no está permitido en V1 en las tools de servidor.
  - `null` limpia el campo/valor; omitir un path no lo toca.
  - El handler lee el documento actual con `findByID`/`findGlobal` usando el usuario, `locale` y `draft` de la petición (`overrideAccess: false`), aplica los cambios sobre una copia construyendo el patch de los campos top-level afectados y llama a `flexicms.update`/`updateGlobal` con `overrideAccess: false` y el mismo usuario. Si no hay permiso de lectura o de actualización, o el path es inválido, devuelve error de tool sin escribir. La Local API no soporta paths: este merge vive en la capa de tools (no se simula que `update` los acepte).
  - En `admin_set_form_fields` el path sigue la misma notación `{ path, value }`, pero se aplica sobre el estado del formulario (R4.10), donde sí se permiten índices numéricos para filas/arrays (`gallery.0.url`).
- **R4.10** **Client tool built-in del Admin: `admin_set_form_fields`.**
  - `admin_set_form_fields({ changes })` es la única client tool built-in de FlexiCMS en V1 y solo existe en la superficie `admin`; no hay client tools built-in en `site` (cada proyecto registra las suyas con `defineClientTool` + `createFlexiChat`, p. ej. `set_theme_colors`).
  - No persiste: aplica cada `{ path, value }` sobre el `draft` reactivo del formulario abierto usando el `updateDraftPath(path, value)` que ya existe en `DocForm.svelte` (~línea 995) y está expuesto por contexto Svelte como `flexicms:updateDraftPath` (el mismo que usan `FieldRenderer` y `BulkUploadForm`). No se duplica la lógica de paths.
  - Acepta los paths que soporta `updateDraftPath`, incluidos índices numéricos (`gallery.0.url`), y conserva su comportamiento: copia inmutable de las ramas hasta el path, limpieza de `fieldErrors[path]`/`submittedErrors[path]` y formulario dirty hasta que el usuario guarda o descarta. Si un path no es válido para el formulario actual, devuelve error de tool sin aplicar el resto.
  - Solo está disponible cuando hay un `DocForm`/`GlobalView` montado (`GlobalView` monta `DocForm`). Como `AdminChat` y `DocForm` son islas Svelte separadas, `DocForm` registra `updateDraftPath` en un puente explícito (`packages/astro/src/lib/admin-docform-bridge.ts` o eventos `window` correlacionados) al montarse y lo desregistra al desmontarse; sin puente activo la tool devuelve error seguro. Si el request trae `context.formMounted === false`, `createChatHandler` omite su definición (no la anuncia al modelo ni la incluye en la validación de mensajes); sin `context` (camino manual de bajo nivel) se mantiene el comportamiento anterior.
- **R4.11** Las tools personalizadas se definen en código del proyecto (`src/ai/*.ts` o equivalente) y se registran en la config; no se ofrece editor/creación de tools ejecutables desde el Admin.

### R5 — Runtime, endpoints y protocolo

- **R5.1** El servidor usa `streamText` del AI SDK con `model`, `system`/`instructions`, `messages` convertidos con `convertToModelMessages`, `tools` y `stopWhen: isStepCount(maxSteps)`. La respuesta es el stream de UI del SDK (`createUIMessageStreamResponse` / `toUIMessageStream`), que transporta texto, partes de tool y estados de aprobación.
- **R5.2** Endpoints:
  - `POST /api/admin/ai/chat` para la superficie `admin` (registrado por el plugin; ruta fija del panel).
  - `POST /api/ai/chat` (o `endpoint` configurado en `assistants.site`, bajo `/api`) para la superficie `site`.
  - Ambos exigen sesión admin válida y responden `Content-Type` de stream del SDK con `Cache-Control: no-store`.
- **R5.3** Request body: `{ id?: string; messages: UIMessage[]; context?: { collection?: string; docId?: string; global?: string; locale?: string; url?: string; formMounted?: boolean; fields?: AiFieldContext[]; activeField?: AiFieldReference; fieldRefs?: AiFieldReference[] } }` (los campos de contexto del formulario se detallan en R13.2). El servidor valida el shape, tamaño (`maxInputChars`), número de mensajes y contexto permitido; `400` si es inválido. Antes de convertir a mensajes de modelo aplica la poda de historial (R15). La respuesta usa el formato de stream de mensajes del AI SDK.
- **R5.4** Errores: `401`/`403` sin sesión admin válida; `404`/`503` si el perfil no está configurado; `429` al superar `requestsPerMinute`; errores internos/proveedor enmascarados con `onError` (sin rutas, stack ni detalles de proveedor). Respuestas de error en JSON cuando no hay stream; una vez iniciado el stream, error controlado del stream.
- **R5.5** Cancelación: el `AbortSignal` del request se propaga a `streamText`/tools; cancelar en el cliente detiene el stream y no persiste un turno parcial como completado. Timeouts/configuración de límites de ejecución se documentan para despliegues serverless con límites de duración.
- **R5.6** `createChatHandler(assistant | options)` devuelve un handler compatible con `config.endpoints`/Request-Response con: guard admin (cookie de sesión de FlexiCMS), rate limit por usuario, validación de body, carga/validación de historial si aplica, armado de `streamText`, aprobaciones firmadas y persistencia `onFinish` si el historial está activo. `aiPlugin` lo usa para registrar las rutas.
- **R5.7** El motor no confía en el cliente para autorización: cualquier client tool/approval se contrasta con el catálogo del perfil; el historial persistido, cuando existe, es la fuente de verdad para reanudar y auditar. En modo sin historial se acepta el `messages` del cliente para el turno, con validación de shape/tamaño y sin conceder permisos adicionales.

### R6 — Seguridad, límites y operación

- **R6.1** Guard de admin obligatorio en los dos endpoints, independiente de que la UI esté oculta. Se reutiliza la sesión/middleware de auth de FlexiCMS y se añaden comprobaciones de `Origin`/CSRF en mutaciones, con `no-store` en todas las respuestas.
- **R6.2** Límites por usuario y perfil en servidor: `maxSteps`, `requestsPerMinute` y `maxInputChars` (defaults R13). El rate limit puede tener almacén enchufable; el default en proceso se documenta con su limitación multi-instancia.
- **R6.3** Las claves de proveedor viven solo en el entorno del servidor; nunca llegan al navegador, descriptor, logs ni historial. Los paquetes de proveedor no se importan desde la entrada isomorfa de `@flexicms/ai`.
- **R6.4** Prompt injection: el contenido leído por tools es dato no confiable; las tools están acotadas por allowlist/scope, las escrituras requieren aprobación, no se expone `delete` por defecto y no hay ejecución de código arbitrario desde el modelo.
- **R6.5** Resultados de tools hacia el modelo/persistencia: truncar a límite configurable, redactar/omitir secretos y no volcar documentos completos; errores de tools enmascarados antes de enviarlos al modelo/cliente (`redactToolErrors`/`onError`).
- **R6.6** Superficie `site`: nunca se renderiza el launcher en HTML cacheado/compartido (SSR por sesión o comprobación cliente tras cargar; idealmente ambas); el endpoint valida sesión y origen; si la web está en otro origen/despliegue se documenta el puente de token admin firmado + CORS con credenciales. No se expone ningún endpoint público anónimo.

### R7 — UI reutilizable (`@flexicms/ai-ui`)

- **R7.1** Componentes base Svelte 5: `ChatPanel` (layout header + mensajes + composer) y primitivas separadas (`ChatHeader`, `ChatMessages`, `ChatMessage`, `ChatComposer`) exportadas desde el paquete; opcionalmente un `ChatWidget`/launcher componiendo las primitivas. Componentes presentacionales/controlados, sin fetch propio salvo `createFlexiChat`.
- **R7.2** Contrato de mensajes basado en `UIMessage` del AI SDK (partes `text`, `tool-*`, estados de tool/aprobación). Las partes de texto se renderizan como burbujas usuario/asistente; las partes de tool/aprobación se renderizan con snippets/renders por defecto mínimos y extensibles por el host (Admin y web pueden mostrar cosas distintas).
- **R7.3** `createFlexiChat({ endpoint, tools, id?, context?, onError? })` envuelve `Chat` de `@ai-sdk/svelte` con transporte `DefaultChatTransport`, registra handlers de client tools (`onToolCall` + `addToolOutput` + `sendAutomaticallyWhen`), expone estado reactivo (`messages`, `status`, `error`) y soporta reanudar una conversación desde mensajes cargados. El host del Admin lo usa con handlers de formulario; la web, con los del editor visual.
- **R7.4** Composer `contenteditable`: crece con el contenido (hasta `max-height` con scroll), placeholder, `role="textbox"`/`aria-multiline`/`aria-label`, pegado solo texto plano, `Enter` envía y `Shift+Enter` nueva línea, respeto a IME (`isComposing`), botón enviar deshabilitado sin texto, limpieza al enviar y foco de vuelta al composer.
- **R7.5** Accesibilidad: lista de mensajes `role="log"` + `aria-live="polite"`, autoscroll al último mensaje, foco visible en controles, labels/aria configurables, estados de tool/anulación legibles.
- **R7.6** Tema y aislamiento: tokens `--fc-chat-*` con fallbacks en cada componente y hoja opcional `@flexicms/ai-ui/styles.css`; propiedades lógicas y estilos scoped; sin variables del Admin ni dependencia de `@flexicms/translations`. Etiquetas (`title`, `placeholder`, `sendLabel`, `messagesLabel`, textos de tools/aprobación) llegan por props. SSR-safe (sin `window`/`document` a nivel de módulo).
- **R7.7** Compatible con `client:load`/`client:visible` en Astro y uso directo en una app Svelte 5; ancho/altura los decide el contenedor (`width: 100%`, `height: 100%`).

### R8 — Shell del Admin

- **R8.1** `.admin-shell` admite tres columnas: `.admin-shell-sidebar`, `.admin-shell-content`, `.admin-shell-chat`. Anchos por variables `--admin-sidebar-width` (275px) y `--admin-chat-width` (380px); estados `--admin-sidebar-current-width`/`--admin-chat-current-width`; clases `template-default--nav-open`/`template-default--chat-open` (patrón `admin-nav-shell`). El grid anima `grid-template-columns` y se actualiza con una única función de sincronización (`admin-chat-shell`).
- **R8.2** Toggle del chat en el header del Admin (visible con `currentUser` y cuando el chat está habilitado en config), con `aria-label`, `aria-expanded`, `aria-controls` y estado visual abierto/cerrado. La preferencia se persiste en cookie `flexicms-admin-chat-open` vía `PUT /api/admin/preferences` (patrón `NAV_OPEN_KEY`) y se lee en SSR para evitar parpadeo.
- **R8.3** Default: **cerrado** si no hay cookie. El panel cerrado ocupa `0px`, no es visible ni focusable (`visibility: hidden`, `inert`/`aria-hidden` gestionados al alternar) y no captura eventos; abierto ocupa `var(--admin-chat-width)`.
- **R8.4** Render condicional: la isla `AdminChat` y la columna/ toggle solo se montan si `flexicmsConfig.admin?.chat?.apiVersion === 1` (y sesión admin); si no hay descriptor, el layout queda a dos columnas sin enviar JS de chat. Un `apiVersion` desconocido se trata como no compatible (sin romper el Admin).
- **R8.5** En móvil (`<= 720px`) el chat es un panel fijo deslizante por la derecha (`width: min(92vw, var(--admin-chat-width))`, z-index de drawer, sombra) abierto/cerrado con la misma clase `template-default--chat-open`; cerrado queda fuera de pantalla/oculto.
- **R8.6** `AdminChat` envuelve `ChatPanel` y mapea tokens `--fc-chat-*` a `--admin-*`/`--theme-*` y textos a las claves i18n del Admin; los mensajes demo del prototipo se eliminan al conectar `createFlexiChat`. El botón/enlace en el header no interfiere con `actions`, selector de locale ni cuenta.
- **R8.7** La superficie `site` no usa este shell del Admin: monta `ChatPanel`/`ChatWidget` de `@flexicms/ai-ui` en la web, con sus propios tokens/labels y `createFlexiChat`.

### R9 — Historial y persistencia (última fase)

- **R9.1** Config por asistente: `history: { enabled?: boolean; retentionDays?: number; visibility?: 'own' }`. Default `enabled: false`; activarlo implica persistir conversaciones (F7).
- **R9.2** Colecciones internas (creadas por `ensureSchema`, ocultas de REST/Admin salvo acceso interno del plugin):
  - `flexicms_ai_conversations`: `id`, `assistant` (`admin`/`site`), `surface` (`admin`/`site`), `userId`, `title?`, `context` (JSON con referencias `collection`/`docId`/`global`/`locale`/`url`), `createdAt`, `updatedAt`, `lastMessageAt`.
  - `flexicms_ai_messages`: `id`, `conversationId`, `seq`, `role`, `parts` (JSON con las partes `UIMessage`), `createdAt`.
  - Índices `(conversationId, seq)` y `(userId, updatedAt)`.
- **R9.3** Persistencia por turno al finalizar (`onFinish` o equivalente): se guardan mensajes usuario/asistente/tool con sus partes; no se guardan claves ni reasoning interno por defecto; los resultados de tools se truncan/redactan (R6.5). Nunca se persiste un turno cancelado como completado.
- **R9.4** Endpoints de historial (autenticados, `visibility: 'own'`): listar conversaciones propias (con `surface`/`assistant`/contexto/título), obtener mensajes de una conversación propia, borrar una conversación propia. `404` o `403` si no pertenece al usuario. El endpoint de chat con `id` carga el historial persistido para reanudar y valida que sea del usuario.
- **R9.5** Reabrir una conversación es solo lectura: hidrata `Chat` con los `UIMessage[]` persistidos y no re-ejecuta tools ni aprobaciones. Idempotencia por `toolCallId`/estado de tool; nunca se duplican efectos de un turno ya completado.
- **R9.6** Retención: job programado con `jobs-queue` (schedule) que elimina conversaciones/mensajes con `updatedAt` anterior a `retentionDays`; borrado de conversaciones al eliminar el usuario o anonimización documentada. `visibility: 'own'` en V1 (sin compartir entre admins).
- **R9.7** Ambas superficies comparten almacén y distinguen por `assistant`/`surface`. El historial guarda referencias de contexto, no copias de documentos; los permisos actuales siguen mandando al ejecutar nuevas tools.

### R10 — Integración con Local API y hosts

- **R10.1** Las tools de servidor operan solo a través de la Local API de FlexiCMS (`getFlexicms()`/`req.flexicms`) con el usuario de la sesión y `overrideAccess: false` por defecto; no escriben directamente en el adapter de base de datos. Así heredan hooks, validación, access, field access, locks, drafts/versions y localización.
- **R10.2** Las client tools actúan solo en el host (estado del formulario, DOM, editor visual) y nunca importan código de servidor ni llaman a la Local API en el navegador. Si una client tool necesita datos/escrituras, llama a un endpoint HTTP (REST o endpoint propio acotado).
- **R10.3** En el Admin, `DocForm` ya expone `updateDraftPath(path, value)` vía contexto Svelte `flexicms:updateDraftPath` (usado por `FieldRenderer`/`BulkUploadForm`/custom fields); `GlobalView` lo hereda al montar `DocForm`. El puente entre el chat (`AdminChat`, isla en `AdminLayout`) y `DocForm` es explícito (módulo puente o eventos `window` correlacionados, patrón live-preview: las islas Svelte no comparten contexto): `DocForm` registra `updateDraftPath` al montar y lo libera al desmontar, y el handler de `admin_set_form_fields` lo invoca con los `changes` ya validados. Los handlers de formulario solo existen cuando hay un `DocForm` montado; el chat global usa las tools de servidor. No se duplica la lógica de edición del formulario.
- **R10.4** Un backend de chat separado del runtime de FlexiCMS (p. ej. servicio externo o sitio estático) consume REST/`createChatHandler` expuesto por HTTP; el contrato de descriptor/endpoint no asume mismo proceso en ese caso.

### R11 — i18n, documentación y DX

- **R11.1** Claves de traducción del chat del Admin en `@flexicms/translations` para `en`/`es`/`ca`/`fr` (las del prototipo: `aiAssistant`, `chatPlaceholder`, `sendMessage`, `openChat`, `closeChat`; se amplían para tools/aprobaciones/historial cuando existan).
- **R11.2** La UI de la web recibe todas sus etiquetas por props (o i18n propio del sitio); `@flexicms/ai-ui` no impone idioma.
- **R11.3** Documentación de usuario en `docs-flexicms/ai/`: overview, configuración y plugin, tools de servidor y `contentTools`, client tools y `createFlexiChat`, superficie web, historial, seguridad y troubleshooting (keys de proveedor, Groq/OpenAI, CORS/sesión, serverless/timeouts).
- **R11.4** Ejemplo en `templates/basic` (config comentada/condicionada a API key, uso de OpenAI y Groq documentado, ejemplo de tool custom/client tool) sin romper el build si no hay clave.
- **R11.5** DX: errores de validación claros con prefijo del paquete; tests con modelo simulado del AI SDK (sin llamadas reales a proveedores); script(s) `pnpm test:ai` para la suite de IA.

### R12 — Verificación y Definition of Done

- **R12.1** Tests unitarios en `packages/ai/tests/` (o equivalente): validación de `aiPlugin`/scope, `defineTool`, catálogo `contentTools` (7 tools, allowlist, args y límites), `changes` por paths (merge de `group`, reemplazo de contenedores, `null`/omitido, paths inválidos, permisos), `createChatHandler` (auth, shapes, límites, errores enmascarados, loop con modelo simulado, aprobaciones, client tools) y persistencia/historial.
- **R12.2** Tests de UI/SSR: render de `ChatPanel`/primitivas con partes `text`/tool/aprobación, a11y básica, composer (si hay DOM/jsdom), `admin_set_form_fields` sobre el puente con `updateDraftPath` (incluye índice numérico y sin formulario montado), y `test/astro/ssr/` para shell de 3 columnas, default cerrado, cookie `CHAT_OPEN_KEY`, render condicional por `admin.chat`, móvil y toggle.
- **R12.3** `pnpm --filter @flexicms/ai typecheck` (si aplica), `pnpm --filter @flexicms/astro typecheck`, typecheck core/translations/ai-ui, `pnpm --dir templates/basic typecheck` y build del template en verde.
- **R12.4** `specs/README.md` actualizado con el área `ai` y el estado real; `spec.md`/`plan.md`/`tasks.md` sin contradicciones en `Estado` y con evidencia citada por fase cerrada.
- **R12.5** No se considera implementada una superficie hasta que su endpoint tiene guard admin efectivo, límites y tests que lo demuestren.

### R13 — Contexto de campo, referencias y tools de lectura eficientes (F9–F10)

- **R13.1** **Puente del formulario ampliado (`DocFormBridge`).** Sin cambiar el contrato existente (`updateDraftPath`, `validatePath`, `snapshot`/`restore`, `document`, `getLocale`, `flushDraft`), el puente expone:
  - `getFields(): AiFieldContext[]`: resumen compacto de los campos editables del documento/global abierto, con la misma notación de paths que `updateDraftPath` (un `group`/tab con nombre incluido en el path, layouts transparentes omitidos, `array`/`blocks`/`richText` como path contenedor, sin campos de sistema ni `join`/`ui`), acotado a `AI_DEFAULTS.maxContextFields` (200).
  - `getFieldValue(path: string): unknown`: lectura del valor actual del draft (sin persistir ni mutar).
  - `getActiveField(): string | undefined`: último campo editable enfocado dentro del formulario; se conserva mientras el formulario siga montado (aunque el foco pase al chat) y se limpia al desmontarlo o cambiar a otro campo.
  - `getRevision(): number` y `getFieldRevision(path: string): number`: contadores monótonos que avanzan cuando el usuario (o acciones del propio formulario) modifican el draft; las escrituras aplicadas por la IA a través de `applyFormFieldChanges` **no** avanzan la revisión de usuario (`beginAiWrites`/`endAiWrites` del puente, siempre cerrados aunque el lote falle). Al desregistrar el puente se liberan los metadatos.
- **R13.2** **Tipos y contexto de campo en la petición.** `@flexicms/ai` declara:
  `AiFieldContext { path: string; label?: string; type: string; localized?: boolean; hasMany?: boolean }` y
  `AiFieldReference { path: string; label?: string; fieldType?: string; value?: unknown }`.
  `AiChatContext` admite `fields?: AiFieldContext[]`, `activeField?: AiFieldReference` y `fieldRefs?: AiFieldReference[]` (además de los actuales). Límites en `AI_DEFAULTS`: `maxContextFields: 200`, `maxFieldRefs: 10`, `maxFieldRefChars: 2000`. El Admin construye `fields` a partir del puente cuando hay formulario montado y resuelve `activeField`/`fieldRefs` **en el momento de enviar** leyendo el draft actual (nunca una copia estática de la conversación). Valores complejos (`richText`, `blocks`, arrays) se envían como texto compacto/truncado a `maxFieldRefChars`; el modelo puede pedir el detalle con una tool de lectura si lo necesita. El servidor valida la forma (claves desconocidas o tipos incorrectos → `400`), rechaza conteos por encima de los máximos (`400`) y trunca valores a `maxFieldRefChars`; `buildContextInstructions` incluye el esquema compacto y los valores referenciados como **datos no confiables** e indica que, con formulario montado, use `admin_set_form_fields` con esos paths y no llame a `content_findByID` para averiguar valores que ya están en el contexto.
- **R13.3** **Referencias `@campo` y campo activo en el chat.**
  - `@flexicms/ai-ui` sigue siendo agnóstica del Admin: `ChatPanel`/`ChatComposer` aceptan `references?: { id: string; label: string }[]` con chips removibles (`onremoveReference`) y un origen opcional de menciones (`mentionItems(query) → { id, label, hint? }[]`). Al escribir `@` al inicio o tras espacio se abre un picker filtrable con teclado (flechas/Enter/Escape); seleccionar una mención **adjunta un chip** (no inserta texto en el mensaje) y avisa al host (`onmentionselect`), que es quien mantiene la lista de referencias; el texto enviado es solo la instrucción. Límite de referencias aplicado por el host (`maxFieldRefs`). Sin origen de menciones el composer conserva el comportamiento actual.
  - En el Admin, el picker lista los campos del puente (por `label` y `path`); si hay campo activo se ofrece como chip preadjunto que el usuario puede quitar. Al enviar, `AdminChat` incluye `fields` (si hay formulario), `activeField`/`fieldRefs` resueltos con el valor actual del draft, limpia los chips y envía; si el usuario escribe sin referencias y hay campo activo, se envía igualmente `activeField` para que "reescribe esto" sepa a qué campo se refiere.
- **R13.4** **Tools de lectura y resultados hacia el modelo.**
  - `content_find`, `content_findByID` y `content_getGlobal` usan `depth` **0 por defecto** (las relaciones solo se hidratan si el modelo pide `depth: 1|2`); el máximo 2 se mantiene.
  - Los resultados que van al modelo son mínimos: se usa `toModelOutput` del AI SDK (expuesto también en `defineTool` como opción tipada) cuando el resultado de ejecución tenga más datos de los que el modelo necesita, sin romper el render de la UI; se elimina ruido de envoltura (p. ej. flags de paginación de `content_find` y documentos completos devueltos por `content_create`/`content_update`/`content_updateGlobal`, que pasan a `{ created|updated, collection|global, id? }`) y se respeta `toolResultMaxChars`. `admin_set_form_fields` devuelve en éxito solo `{ applied }`; en conflicto de concurrencia devuelve `{ applied: 0, conflict: true, paths }` (solo nombres de path, sin valores); el resto de errores son seguros y sin valores.
  - Las instrucciones de contexto indican que no se lea el documento completo para obtener campos ya presentes en `fields`/`fieldRefs` y que, con formulario montado, la edición va por `admin_set_form_fields`; `content_update`/`content_create` quedan para cuando no hay formulario o se pide un cambio persistido explícito.
- **R13.5** `admin_set_form_fields` deja de anunciarse cuando `context.formMounted === false` explícito (R4.10); sin `context` se mantiene por compatibilidad con el camino manual.

### R14 — Edición contextual en el draft y concurrencia (F10)

- **R14.1** La edición contextual usa el catálogo existente: el modelo genera el contenido nuevo y lo aplica con `admin_set_form_fields({ changes })` sobre el draft (uno o varios campos en una sola llamada). No se añaden tools built-in por verbo (`admin_rewrite_field`, `admin_translate_field`, `admin_summarize_field`, …). Sin formulario montado se mantiene `content_update`/`content_updateGlobal` con aprobación firmada.
- **R14.2** **Conflicto por edición concurrente.** Al iniciar un turno, `AdminChat` captura la revisión del draft (`getRevision()`/`getFieldRevision(path)` del puente) y la pasa a `applyFormFieldChanges(changes, { sinceRevision })`. Al aplicar los `changes` de la IA, si el usuario modificó alguno de los paths objetivo después de ese inicio de turno, la tool **no sobrescribe**: rechaza el lote completo de forma atómica (sin escrituras parciales), conserva el valor del usuario y devuelve `{ applied: 0, conflict: true, paths }` (solo nombres de path, sin valores) para que el modelo lo comunique o vuelva a leer el campo. Las escrituras de la IA no cuentan como edición de usuario. Si el usuario no tocó los paths objetivo, el lote se aplica con normalidad aunque haya editado otros campos. Sin `sinceRevision` (llamadas de bajo nivel/tests previos) no se comprueba conflicto.
- **R14.3** **Semántica del borrador.** Las tools contextuales escriben solo en el draft (`updateDraftPath`), dejan el formulario dirty y no guardan ni publican; el usuario decide con el flujo existente (Guardar/Descartar/versions). En esta iteración no hay UI separada de propuesta con aceptar/rechazar: la revisión es el estado dirty del formulario y el snippet de la tool en el chat muestra los paths aplicados (claves i18n nuevas en `en`/`es`/`ca`/`fr`).
- **R14.4** `applyFormFieldChanges` mantiene validación de paths (`validatePath`), límite de 50 cambios y atomicidad (snapshot/restore); un path inválido o un conflicto no deja cambios aplicados.

### R15 — Presupuesto y poda de historial en servidor (F11)

- **R15.1** Config por asistente: `limits.maxHistoryChars` (entero positivo; default `24000`, `AI_DEFAULTS.maxHistoryChars`), validado en `aiPlugin` y en `createChatHandler` (`resolveAiLimits`). Documentado como presupuesto de caracteres de los mensajes que se envían al modelo, no del historial persistido.
- **R15.2** **Poda antes de `convertToModelMessages`.** Con el historial ya fusionado (persistido si `history.enabled` + mensajes nuevos) y tanto con historial activo como sin él, `createChatHandler` construye la lista que ve el modelo aplicando este orden determinista cuando supera `maxHistoryChars`:
  1. Conservar siempre el turno actual (último mensaje de usuario y lo generado después) y el último mensaje de usuario.
  2. Conservar íntegras las partes de la última respuesta del asistente si tienen tool calls sin resolver, resultados pendientes o aprobaciones pendientes (el loop debe poder continuar).
  3. Sustituir resultados de tools de turnos anteriores ya completados por un marcador corto (`[omitted tool result]`) manteniendo válidos los pares tool-call/tool-result (nunca un tool-call sin su resultado ni al revés; nunca una respuesta de aprobación huérfana).
  4. Eliminar turnos completos antiguos como unidad (usuario + asistente + tools) hasta estar dentro del presupuesto.
  Si un único turno excede el presupuesto se conserva al menos el último mensaje de usuario y se podan antes sus resultados de tools. La poda no muta los mensajes locales del cliente ni el historial persistido (que sigue guardando el turno completo con el truncado/redacción de R6.5); solo afecta a lo que se envía al modelo.
- **R15.3** Sin summarización automática en esta iteración (diferida); la poda debe ser suficiente para conversaciones largas y quedar documentada.
- **R15.4** Tests con modelo simulado capturando los mensajes recibidos: sin exceso no se toca nada; con exceso se aplica el orden de poda, se preservan pares tool-call/resultado, aprobaciones pendientes y el último mensaje de usuario; historial persistido intacto; `maxHistoryChars` validado.

### R16 — Telemetría de uso y cierre (F12)

- **R16.1** `createChatHandler` acepta `onUsage?: (event: AiUsageEvent) => void | Promise<void>` y el perfil del asistente en `aiPlugin` lo admite (opcional). `AiUsageEvent`: `{ surface, userId, conversationId?, status: 'completed' | 'aborted' | 'error', inputTokens?, outputTokens?, totalTokens?, steps, toolCalls: Array<{ name: string; count: number }>, modelMessageCount, prunedMessages: number, durationMs }`. Los tokens salen de `usage`/`totalUsage` del AI SDK (indefinidos si el proveedor no los da); nunca incluye contenido de mensajes, prompts, entradas/salidas de tools, claves ni emails.
- **R16.2** Se invoca una vez por petición al terminar el stream (también en cancelación/aborto o error controlado), con `try/catch`: un fallo o rechazo del callback nunca rompe el stream ni la respuesta. Por defecto no se persiste telemetría; el ejemplo del template/documentación muestra cómo loguearla o reenviarla.
- **R16.3** Tests: evento emitido una vez con usage simulado, campos prohibidos ausentes, callback que lanza no rompe la respuesta, estado `aborted`/`error` correcto y validación de que `onUsage` es función en plugin/handler.
- **R16.4** Documentación e i18n: `docs-flexicms/ai/` cubre contexto de campo/referencias `@`, edición contextual y conflictos, `depth` 0 por defecto, poda de historial y `maxHistoryChars`, `onUsage` y las optimizaciones diferidas; claves nuevas del Admin (picker `@`, chips de referencia, conflicto) en `en`/`es`/`ca`/`fr`; ejemplo mínimo de `onUsage` en `templates/basic`.

## Fuera de alcance (V1)

- Chat público/anónimo o para usuarios finales del sitio.
- Autoría/edición de tools ejecutables desde la UI del Admin.
- RAG, embeddings, bases vectoriales, ingesta de documentos o búsqueda semántica.
- Integración MCP como fuente de tools por defecto (se podrá evaluar sobre el AI SDK más adelante).
- Multi-agente, voz, generación de imágenes, facturación/consola de costes.
- Historial compartido entre administradores o roles distintos de `own`.
- UI en React/Vue/Angular (solo Svelte 5 en V1; `@flexicms/ai` permanece agnóstico de framework).
- GraphQL.

## Diferido (no entra en F9–F12)

- Clasificación ligera de intención en cliente o con una segunda llamada al modelo; atajos de UI (chips de sugerencia) pueden añadirse aparte.
- Tools built-in por verbo (`rewriteField`, `improveField`, `summarizeField`, `translateField`): se cubren con contexto de campo + `admin_set_form_fields`.
- UI de propuesta con diff y aceptar/rechazar separada del draft/versions existentes.
- Summarización automática de conversaciones largas (sustituye/poda de mensajes con resumen persistido).
- Prompt caching afinado, model routing por tarea, token budgeting por proveedor y tools dinámicas por pantalla más allá de omitir `admin_set_form_fields` sin formulario.
- Más fuentes de contexto automático (selección de texto en editor, diffs de versiones, relaciones abiertas).

## Definition of Done

- [x] **F0** — Spec registrada en `specs/ai/` (`spec.md`, `plan.md`, `tasks.md`) y fila/área añadida en `specs/README.md`.
- [x] **F1** — `@flexicms/ai` base y `@flexicms/ai-ui` formalizados con tipos/contratos, AI SDK y tests.
- [x] **F2** — `@flexicms/plugin-ai` con `aiPlugin`, validación, descriptor `admin.chat` y shell del Admin condicionado (default cerrado, sin demo).
- [x] **F3** — Endpoint/runtime `createChatHandler` con guard admin, streaming AI SDK, OpenAI, límites y errores enmascarados.
- [x] **F4** — Catálogo `content_*` (7 tools de R4.8), `changes` por paths con merge de grupos (R4.9), `contentTools` con Local API, allowlist, aprobaciones y tests con modelo simulado.
- [x] **F5** — Client tools + `createFlexiChat` + `admin_set_form_fields` reutilizando `updateDraftPath` vía puente de formulario del Admin, probados.
- [x] **F6** — Superficie `site` (endpoint y UI) con sesión admin, sin caché y ejemplo/documentación.
- [x] **F7** — Historial y retención (colecciones internas, endpoints propios, job programado) implementados y probados.
- [x] **F8** — Docs de usuario, verificación completa (tests/typechecks/build) y actualización final de `specs/README.md`.
- [x] **F9** — Contexto de campo y referencias `@campo`: puente ampliado (`getFields`/`getFieldValue`/`getActiveField`/revisiones), `AiChatContext` extendido y validado con límites, picker `@`/chips en `@flexicms/ai-ui` y resolución al enviar en `AdminChat`, `admin_set_form_fields` omitida con `formMounted: false` (R13.1–R13.3, R13.5). Evidencia: `packages/astro/src/lib/admin-form-context.ts`, `packages/astro/src/lib/admin-docform-bridge.ts`, `packages/ai/src/server/chat-handler.ts`, `packages/ai-ui/src/mentions.ts`, `AdminChat.svelte`, `DocForm.svelte`, `test/astro/ssr/admin-chat.spec.ts` y `packages/ai/tests/chat-handler.test.ts`.
- [x] **F10** — Edición contextual, concurrencia y salidas mínimas: `depth` 0 por defecto, `toModelOutput`/resultados compactos, instrucciones que evitan lecturas innecesarias, conflicto atómico por edición concurrente del usuario y tests con modelo simulado (R13.4, R14). Evidencia: `packages/ai/src/server/tool.ts`, `packages/ai/src/server/content-tools.ts`, `packages/ai/src/server/chat-handler.ts`, `packages/astro/src/lib/admin-docform-bridge.ts`, `AdminChat.svelte`, tests en `packages/ai/tests/{content-tools,ai-contracts,chat-handler}.test.ts` y `test/astro/ssr/admin-chat.spec.ts`.
- [ ] **F11** — Poda de historial en servidor con `limits.maxHistoryChars`: orden de poda, preservación de tool calls/resultados y aprobaciones pendientes, historial persistido intacto y tests (R15).
- [ ] **F12** — Telemetría `onUsage` sin contenido ni secretos (R16.1–R16.3), docs/i18n/ejemplo (R16.4), verificación completa y actualización de `specs/README.md`.
