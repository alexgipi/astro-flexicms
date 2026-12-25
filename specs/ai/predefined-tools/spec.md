# Spec Predefined tools del asistente AI — contenido y UI Admin

- **Referencia:** Vercel AI SDK v7 (`ToolLoopAgent`, `tool()`, `toolApproval`, `toModelOutput`, tools cliente/contexto) y la Local API de FlexiCMS (`specs/local-api/`).
- **Ámbito:** catálogo y configuración de tools predefinidas del asistente AI: `contentTools` (Local API, servidor), `adminTools` (tools de UI del Admin, client-side) y sus widgets/instrucciones por defecto con overrides. No incluye tools de negocio del proyecto ni un catálogo de acciones de infraestructura.
- **Última actualización:** 2026-12-23
- **Estado:** ✅ Implementada y verificada (Fases 0–4, incluida 1b: widgets/instrucciones default y `modelOutput`).
- **Depende de:** [`../../local-api/`](../../local-api/) (L1–L5, L12–L23, L31–L36), [`../../access-control/`](../../access-control/), [`../../jobs-queue/jobs/`](../../jobs-queue/jobs/) (runtime de jobs) y la base ya implementada de tools del asistente (`packages/ai/src/server/tool.ts` `defineFlexiTool`/`resolveFlexiTools`, `packages/ai/src/server/widgets.ts` `withWidgetModelOutput`, `packages/ai/src/server/chat-handler.ts`).
- **Relacionado:** `templates/basic/flexicms.config.ts` (ejemplo de `tools` y `toolWidgets`), `packages/plugin-ai/`, `packages/ai-ui/`, `packages/astro/src/components/admin/AI/AdminChat.svelte`.

## Contexto y decisiones

Hoy el asistente Admin solo dispone de las tools que el proyecto declara en `assistants.admin.tools` (AI SDK `tool()` o `defineFlexiTool`). Las capacidades genéricas del CMS (consultar contenido, leer o modificar el draft del formulario abierto, conocer la vista actual) no están disponibles de serie, pero tampoco debe obligarse a cada proyecto a reimplementarlas ni exponerse una tool por colección/campo.

Se adopta un modelo híbrido con tres bloques:

1. **`contentTools` (servidor, Local API):** tools genéricas reutilizables en el chat del Admin, en jobs del servidor y en futuros asistentes públicos. Dependen de `defineFlexiTool` y del runtime `{ flexicms, req, user, source }`. No están ligadas a la UI.
2. **`adminTools` (UI Admin, cliente):** tools que solo tienen sentido en la superficie `admin` y necesitan el puente de contexto/ejecución del navegador. Se configuran en un único nivel plano, sin subgrupos (`form`, `view`, `navigation`), porque todas comparten el mismo ciclo de vida cliente.
3. **`tools` (proyecto):** tools de negocio o externas (weather, Stripe, CRM, emails concretos, etc.). Siguen siendo responsabilidad del proyecto; no se incluyen en el plugin.

Decisiones explícitas:

- **Defaults útiles:** en un asistente Admin configurado, `contentTools.read` y las `adminTools` seguras están activas por defecto; `write`/`delete` quedan desactivadas por defecto y requieren opt-in + aprobación. `contentTools: false` y `adminTools: false` desactivan todo el bloque.
- **Una tool genérica, no una por colección:** las colecciones/globals se pasan como parámetro validado y el modelo puede consultar la estructura con `content_describe`. Esto evita explosión de tools, tokens y mantenimiento.
- **La UI Admin no persiste:** `adminTools` solo leen o modifican el estado local del Admin (draft del formulario, vista, navegación, preview). Guardar/publicar/borrar pertenece a `contentTools.write` (o a las acciones normales del formulario).
- **Seguridad explícita:** las tools de contenido llaman a la Local API con `overrideAccess: false`, `user` y `req` del runtime; nunca omiten access control ni exponen campos ocultos. Las tools de UI no ejecutan operaciones de base de datos.
- **Composición:** `tools`, `contentTools` y `adminTools` se resuelven en un único ToolSet por asistente; los nombres built-in están reservados y una colisión con una tool del proyecto es un error de configuración.
- **Widgets por defecto e instrucciones (R9):** las built-ins `content_*` traen widget por defecto en `@flexicms/ai-ui` e instrucción por defecto en un manifiesto compartido, sin config ni `importMap`. El proyecto puede sobreescribir componente y/o instrucción con `toolWidgets`, o desactivar el widget con `false`. `modelOutput` (default `'full'`) separa la política del widget de lo que recibe el modelo: `'full'` respeta el output de la tool (incluido su `toModelOutput` propio); `'confirmation'` lo sustituye por una confirmación solo en el chat con UI. En jobs/servidor sin UI se omiten widget, instrucción de widget y confirmación; el `toModelOutput` propio de la tool sigue aplicándose porque es parte de la tool de AI SDK.
- **No entra en esta spec:** `jobs_queue`, `sendEmail` genérico, uploads, gestión de usuarios/permisos/configuración, GraphQL ni tools de escritura sin flujo de aprobación.

## Requisitos

### R1 — Configuración y defaults de `contentTools`

- **R1.1** `assistants.admin` acepta `contentTools?: false | ContentToolsOptions` (y el tipo se comparte para futuros asistentes que usen Local API).
- **R1.2** Forma de `ContentToolsOptions`:

  ```ts
  interface ContentToolsOptions {
  	/** Habilita tools de lectura. Default: true. */
  	read?: boolean;
  	/** Habilita create/update/updateGlobal. Default: false. Requiere aprobación. */
  	write?: boolean;
  	/** Habilita delete. Default: false. Requiere write: true y aprobación. */
  	delete?: boolean;
  	/** Colecciones permitidas. Default: todas. */
  	collections?: true | '*' | string[];
  	/** Globals permitidos. Default: todos. */
  	globals?: true | '*' | string[];
  }
  ```

- **R1.3** Si `contentTools` se omite, se aplican los defaults (`read: true`, `write: false`, `delete: false`, `collections: '*'`, `globals: '*'`). Si es `false`, no se expone ninguna tool `content_*`. Si es un objeto, las claves omitidas usan su default.
- **R1.4** `collections`/`globals` limitan tanto lectura como escritura. `[]` significa “ninguna”; `true`/`'*'` significa todas las configuradas. Un slug inexistente en la configuración efectiva es un error de `aiPlugin` con prefijo `[flexicms:ai]` (validado al aplicar el plugin sobre la config acumulada).
- **R1.5** `write`, `delete`, `read`, `collections` y `globals` se validan en tipo y forma; claves desconocidas, booleanos no booleanos o valores no válidos lanzan error explícito. `delete: true` con `write: false` es error.
- **R1.6** Los nombres `content_*` y `admin_*` son reservados: si `assistants.admin.tools` define uno de esos nombres, `aiPlugin` lanza error. Las tools del proyecto no pueden sobrescribir una built-in.
- **R1.7** `contentTools` no forma parte del descriptor serializable `admin.chat` ni de la configuración enviada al cliente.

### R2 — Tools `content_*` de lectura (default)

- **R2.1** Si `read` está activo (default), se exponen las siguientes tools, filtradas por `collections`/`globals`:

  | Tool | Contrato |
  | --- | --- |
  | `content_describe` | Lista colecciones/globals permitidos y metadatos compactos de campos: nombre, tipo, `required`, `localized`, opciones, `relationTo`, bloques y campos de bloque. Omite campos `hidden` y campos sin `access.read` para el usuario actual. |
  | `content_find` | Lista documentos de una colección permitida: `collection`, `where?`, `sort?`, `limit?` (default 10, burbuja máxima 25), `page?`, `depth?` (0–2, default 0), `select?`, `locale?`, `fallbackLocale?`, `draft?`. Devuelve `{ docs, totalDocs, limit, page, totalPages }` compacto. |
  | `content_findByID` | Lee un documento por `collection` + `id`, con `depth?`, `select?`, `locale?`, `fallbackLocale?`, `draft?`. Devuelve el documento o `null`. |
  | `content_findGlobal` | Lee un global permitido por `slug`, con `depth?`, `select?`, `locale?`, `fallbackLocale?`, `draft?`. |
  | `content_count` | Cuenta documentos de una colección permitida con `where?`, `locale?`, `fallbackLocale?`; devuelve `{ totalDocs }`. |
  | `content_findDistinct` | Valores únicos de un campo real de una colección permitida (`field`, `where?`, `limit?`, `locale?`, `fallbackLocale?`). |

- **R2.2** Las tools se implementan con `defineFlexiTool` y reciben `{ flexicms, req, user, source, abortSignal }`. Toda operación llama a la Local API con `overrideAccess: false`, `user` y `req` del runtime; nunca con `overrideAccess: true` por defecto.
- **R2.3** La validación de `collection`/`slug` rechaza valores fuera del scope configurado antes de invocar la Local API. `draft: true` solo se acepta si Drafts está habilitado en la colección/global; `select` no puede seleccionar campos ocultos/sin permiso (lo refuerza la Local API, además de la validación de scope). En lecturas (`content_find`, `content_findByID`, `content_findGlobal`, `content_findOrCreate` y el merge de `content_validate`), con Drafts habilitado `draft` por defecto es `true` (última versión/snapshot draft o autosave); solo `draft: false` explícito lee la versión publicada.
- **R2.4** Los parámetros y salidas tienen límites explícitos: `limit` máximo, `depth` máximo 2, `page` entero positivo, `select` acotado y salida serializada compacta. Los errores de access/validación/not found de la Local API se devuelven como error de tool seguro (sin stack, rutas ni secretos), manteniendo el mismo mensaje canónico que la Local API cuando sea seguro.
- **R2.5** `content_describe` no expone campos `hidden` ni datos de configuración sensibles; no incluye valores de documentos, solo metadatos.
- **R2.6** Las tools de lectura son independientes de la superficie: pueden resolverse en jobs con `resolveFlexiTools` / `createFlexiAgent({ runtime: { flexicms, req, user, source: 'job' } })` siempre que el proyecto las pase o use la factoría; no dependen de Svelte ni de `AdminChat`.
- **R2.7** Las tools de lectura respetan `locale`/`fallbackLocale` de la Local API (L12) y propagan `abortSignal` del runtime a las operaciones cuando la Local API lo permita.

### R3 — Tools `content_*` de escritura y borrado (opt-in, con aprobación)

- **R3.1** Con `write: true` se exponen:

  | Tool | Contrato |
  | --- | --- |
  | `content_create` | `collection`, `data` (objeto validado contra el schema de la colección), `draft?`, `locale?`. Requiere permiso `create` con `overrideAccess: false`, `user`, `req`. |
  | `content_update` | `collection`, `id`, `data`, `draft?`, `status?`, `locale?`, `autosave?` (solo si la config lo permite). Requiere permiso `update`. |
  | `content_updateGlobal` | `slug`, `data`, `draft?`, `status?`, `locale?`, `autosave?`. Requiere permiso `update`. |

- **R3.1b** `status?: 'draft' | 'published'` (solo en colecciones/globals con Drafts): `'published'` publica el último snapshot draft (incluidos sus campos pendientes) y `'draft'` despublica; `data` puede ir vacío si solo cambia el estado. No se combina con `autosave: true`. Requiere aprobación como el resto de escrituras.

- **R3.2** Con `delete: true` (implica `write: true` en la práctica y se valida como error si `write` es `false`) se expone `content_delete`: `collection`, `id`, opcionalmente `where` no incluido en V1. Requiere permiso `delete`. El borrado debe ser explícito y con aprobación; no se expone por defecto.
- **R3.3** Todas las tools de escritura/borrado tienen `needsApproval`/configuración de `toolApproval` de usuario (`'user-approval'`) en el agente del chat. Ninguna se ejecuta sin aprobación explícita del usuario. El agente/handler y la UI deben soportar el ciclo de aprobación (solicitud → aprobar/denegar → tool result) antes de habilitar `write`/`delete`.
- **R3.4** Mientras el flujo de aprobación no esté disponible en el host (`ai-ui`/`chat-handler`), `aiPlugin` no debe habilitar silenciosamente `write`/`delete`: o rechaza la configuración con un error claro o las omite documentándolo; la opción recomendada para V1 es error explícito de configuración si se pide `write: true` sin soporte de aprobación.
- **R3.5** `content_update`/`content_delete` no aceptan `where` bulk en V1; solo operaciones por `id` para mantener aprobación y auditoría acotadas.
- **R3.6** Las tools de escritura usan las mismas reglas de scope (`collections`/`globals`), `overrideAccess: false`, `user`, `req` y validación de entrada que las de lectura. Los hooks, validaciones y access de la Local API se ejecutan sin atajos.
- **R3.7** Los errores de escritura/borrado no se ocultan; se devuelven al modelo con el formato seguro de tool error y la UI muestra el error de la herramienta.

### R4 — `adminTools` (UI Admin, plano)

- **R4.1** `assistants.admin` acepta `adminTools?: false | AdminToolsOptions` con claves **planas**, sin subgrupos:

  ```ts
  interface AdminToolsOptions {
  	readFormFields?: boolean;  // admin_read_form_fields
  	setFormFields?: boolean;   // admin_set_form_fields
  	readViewContext?: boolean; // admin_read_view_context
  	navigate?: boolean;        // admin_navigate
  	openPreview?: boolean;     // admin_open_preview
  }
  ```

- **R4.2** Defaults en `assistants.admin`: `readFormFields`, `setFormFields`, `readViewContext`, `navigate` y `openPreview` son `true` cuando el host Admin soporta el puente cliente; `adminTools: false` desactiva todas y un objeto sobrescribe solo las claves indicadas. En `assistants.site` (o cualquier superficie no Admin), `adminTools` es error de configuración.
- **R4.3** Una `adminTool` solo se incluye en el ToolSet de una petición cuando la UI Admin envía el contexto/puente necesario:
  - form mounted → `admin_read_form_fields` y `admin_set_form_fields` disponibles;
  - contexto de vista → `admin_read_view_context` disponible;
  - preview configurada → `admin_open_preview` disponible; `admin_navigate` según contexto de navegación.
  Si no hay puente/contexto, la tool no se anuncia al modelo (no se ofrece una tool que fallará).
- **R4.4** Contratos de tools:

  | Tool | Tipo | Contrato |
  | --- | --- | --- |
  | `admin_read_form_fields` | client tool | `{ paths: string[] }` (1–10 paths exactos). Devuelve metadatos del campo y el valor actual del draft abierto, solo lectura; nunca modifica el formulario. |
  | `admin_set_form_fields` | client tool | `{ changes: [{ path: string; value: unknown }] }` (1–20 cambios). Aplica cambios al draft local del formulario sin guardar ni publicar; valida paths/valores con el puente del formulario y muestra el resultado al usuario. |
  | `admin_read_view_context` | client tool | Sin parámetros o `{}`. Devuelve contexto de la vista actual: colección/global/documento, modo lista/edición, locale, filtros/orden si aplica y si hay cambios sin guardar. Solo lectura. |
  | `admin_navigate` | client tool | Abre una colección, un documento o un global dentro del Admin. Valida que el destino exista y que sea una ruta interna del Admin; si el formulario actual tiene cambios sin guardar debe bloquear/pedir confirmación antes de navegar. |
  | `admin_open_preview` | client tool | Abre la preview del documento actual usando `admin.preview`/Live Preview ya resueltos por el Admin. Si no hay preview disponible es un no-op con error seguro para el modelo. |

- **R4.5** Las `adminTools` son **client tools**: su `execute` se ejecuta en el navegador a través del puente Svelte/AI SDK (`addToolOutput`/`onToolCall` o equivalente), no en el endpoint servidor. El servidor solo anuncia definiciones, valida contexto y transporta el ciclo de tool.
- **R4.6** `admin_set_form_fields` no escribe en base de datos: solo actualiza el estado del formulario abierto (draft local visible) y no requiere aprobación de servidor; `admin_read_*` son solo lectura. `admin_navigate` no debe perder cambios sin guardar y `admin_open_preview` solo abre URLs de preview configuradas.
- **R4.7** Compatibilidad de host: el descriptor `admin.chat` debe anunciar la capacidad de client tools/contexto Admin (campo de versión/capacidad) y `AdminChat`/`ai-ui` debe implementar el puente. Si el host no la anuncia, `aiPlugin` no anuncia `adminTools` (o falla la validación según se decida en implementación) y nunca deja al modelo esperando una tool cliente sin ejecutor.
- **R4.8** El contexto enviado por AdminChat se valida en servidor con límites (máximo de campos/paths/refs, longitudes máximas) y se trata como dato no confiable; nunca se ejecuta como instrucciones ni se confía en él para rutas fuera del Admin.

### R5 — Resolución, composición y `toolWidgets`

- **R5.1** El ToolSet efectivo del asistente se construye en este orden: tools `content_*` según config + tools `admin_*` según config/contexto + `tools` del proyecto. Los nombres duplicados entre bloques o dentro de `tools` son error de configuración.
- **R5.2** `withWidgetModelOutput` se aplica **solo** cuando una tool tiene widget efectivo y `modelOutput: 'confirmation'` (R9.5): sustituye el resultado que verá el modelo por la confirmación del widget. Con `modelOutput: 'full'` (default) no se envuelve la tool y se respeta su `toModelOutput` propio si existe o su output original si no. Las instrucciones de presentación usan la personalizada o, si no, la por defecto de R9.
- **R5.3** La validación de `toolWidgets` acepta claves de tools del proyecto, de tools built-in efectivamente habilitadas **y** de nombres de widgets por defecto de built-ins habilitadas. Una clave que no corresponde a ninguna tool/widget efectivo es error; un widget para una tool built-in deshabilitada por config es error explícito. Las reglas de overrides y desactivación están en R9.4.
- **R5.4** Las tools built-in no necesitan ser redefinidas por el proyecto; las factorías de `@flexicms/ai/server` quedan exportadas para quien quiera usarlas en jobs o composiciones propias, mientras `@flexicms/plugin-ai` las cablea según configuración. Los widgets por defecto viven en `@flexicms/ai-ui` y se activan sin configuración ni ruta en `importMap` (R9).
- **R5.5** `createChatHandler` construye el runtime por petición (`flexicms`, `req`, `user`, `source`) para las built-ins igual que para las `defineFlexiTool` del proyecto; `createFlexiAgent` permite resolverlas en jobs con `runtime`.

### R6 — Seguridad, límites y errores

- **R6.1** Access control: toda operación de contenido usa `overrideAccess: false`, `user` y `req`; las tools nunca realizan consultas directas a la DB, SQL/Mongo crudo ni saltan hooks/validaciones.
- **R6.2** Datos sensibles: se filtran campos `hidden`/auth y se respeta field access en metadatos y resultados; nunca se devuelven contraseñas, tokens, `_verificationToken`, config secreta ni valores de campos ocultos.
- **R6.3** Límites de entrada/salida: `limit`, `depth`, `select`, `page`, paths de formulario y cambios tienen máximos constantes documentados; el resultado de las tools es compacto y sin stack traces.
- **R6.4** Prompt injection: contenido/valores de documentos y contexto de UI son datos no confiables; no se usan como instrucciones del sistema ni para construir rutas fuera de las permitidas.
- **R6.5** Aprobaciones: `content_create`, `content_update`, `content_updateGlobal` y `content_delete` requieren aprobación de usuario; `delete` es opt-in separado y no se expone por defecto.
- **R6.6** Logs/telemetría: los errores de tool se registran sin secretos ni bodies completos; la UI recibe un mensaje seguro.

### R7 — Documentación, ejemplo y compatibilidad

- **R7.1** Documentación de usuario en `docs-flexicms/ai/predefined-tools.md` (o el nombre equivalente del índice de docs AI): configuración, defaults, tabla de tools, permisos/aprobaciones, límites, widgets e instrucciones por defecto, overrides (`component`/`responseInstructions`/`modelOutput`: `full` default vs `confirmation`/`false`), tabla de precedencia con el `toModelOutput` propio de la tool, cómo desactivar (`contentTools: false`, `adminTools: false`, `toolWidgets.<tool>: false`) y cómo combinarlas con `tools`/`toolWidgets`; debe dejar claro que widgets, instrucciones de widget y confirmación no aplican en jobs/servidor sin UI, pero el `toModelOutput` propio de la tool sí se aplica siempre.
- **R7.2** `templates/basic/flexicms.config.ts` mantiene el ejemplo mínimo con solo `tools`/`toolWidgets` y comenta cómo activar `contentTools`/`adminTools`, desactivar defaults, usar `modelOutput: 'full'` con instrucciones condicionales o `confirmation`, y sobreescribir un widget; no requiere configuración extra para obtener las tools seguras y sus widgets por defecto.
- **R7.3** La API pública se exporta desde los puntos canónicos: factorías/tipos en `@flexicms/ai/server` y opciones en `@flexicms/plugin-ai`; no se rompe la compatibilidad de `tools`/`toolWidgets` salvo el rename explícito del campo de widget `instructions` → `responseInstructions` (R9.4), que debe rechazarse con error de migración claro si se usa el nombre antiguo.
- **R7.4** `admin.chat` mantiene compatibilidad con hosts que no soportan el puente cliente: las `adminTools` no se anuncian y el asistente conserva `contentTools`/`tools`.

### R8 — Verificación

- **R8.1** Unit tests de validación/defaults de `contentTools` (`false`, omitido, `read/write/delete`, scopes `true`/`'*'`/arrays/`[]`, slugs inexistentes, colisiones).
- **R8.2** Unit tests de `adminTools` (solo Admin, defaults, flags individuales, `false`, claves desconocidas, omisión sin puente/contexto).
- **R8.3** Tests de tools `content_*` con Local API/fake: scope permitido, access denegado con `overrideAccess: false`, `user`/`req` propagados, `hidden`/field access filtrados, límites de `limit`/`depth`, `draft`/`locale` propagados, errores seguros.
- **R8.4** Tests de composición: built-ins + `tools` + `toolWidgets`, `withWidgetModelOutput` sobre built-ins, colisiones y claves de widget inválidas; agentes en jobs con `runtime` y chat Admin por petición.
- **R8.5** Tests de client tools Admin: contexto validado, lectura/escritura de draft sin persistir, vista, navegación con dirty guard, preview y ausencia de anuncio sin puente.
- **R8.6** Tests del flujo de aprobación para `write`/`delete`: aprobar/denegar, no ejecutar sin aprobar, error si se pide write sin soporte.
- **R8.7** Typecheck de `@flexicms/{ai,ai-ui,plugin-ai,astro}`, `templates/basic` y build del template; suites `pnpm run test:ai`, core/hooks aplicables y test específico de la spec. Los tests de widgets/instrucciones por defecto y su omisión sin UI están en R9.8.

### R9 — Widgets por defecto, instrucciones y `modelOutput` de built-ins

- **R9.1** Los widgets por defecto de las tools built-in viven en **`@flexicms/ai-ui`** (componentes Svelte SSR-safe en `packages/ai-ui/src/components/tool-widgets/` y registro `DEFAULT_TOOL_WIDGETS`), no en la config del proyecto ni en `importMap`. Se activan sin configuración adicional cuando la tool built-in correspondiente está habilitada. El registro cubre las tools `content_*` con resultado visual (lectura: `content_describe`, `content_find`, `content_findByID`, `content_findGlobal`, `content_count`, `content_findDistinct`; escritura/borrado: `content_create`, `content_update`, `content_updateGlobal`, `content_delete` cuando estén habilitadas). Las `adminTools` no tienen widget por defecto: su efecto es la propia UI/acciones cliente; pueden mostrar chip genérico o, si se permite, override custom.
- **R9.2** Cada widget por defecto tiene su **instrucción por defecto para el modelo** definida internamente en el servidor/compartido (no por el usuario): un manifiesto en `@flexicms/ai` (p. ej. `PREDEFINED_TOOL_WIDGETS` / `DEFAULT_WIDGET_RESPONSE_INSTRUCTIONS`) asocia `toolName -> { responseInstructions }` con textos específicos por tool (no una única frase genérica). Las instrucciones asumen el default `modelOutput: 'full'`: guían al modelo a **usar los datos para razonar/responder sin reproducir la tabla/lista completa** del widget (p. ej. `content_findDistinct` puede usar los títulos para proponer uno nuevo, pero no enumerar todos; `content_count` puede responder el número si se pregunta). El manifiesto no importa Svelte; un test de paridad comprueba que las claves con widget por defecto coinciden con `DEFAULT_TOOL_WIDGETS` de `@flexicms/ai-ui`.
- **R9.3** Resolución en la UI: `ChatPanel`/`ChatMessage` usan `resolvedToolWidgets = { ...DEFAULT_TOOL_WIDGETS, ...overrides }` (precedencia: widget por defecto → override del proyecto → chip genérico si no hay widget). `AdminChat` resuelve del descriptor solo los overrides custom vía `importMap`; el descriptor nunca incluye los widgets por defecto. Los componentes por defecto son SSR-safe, usan tokens `--fc-chat-*` y no dependen de `@flexicms/translations` (las etiquetas que necesiten se reciben del host/ChatLabels o son data-driven).
- **R9.4** Overrides del proyecto con `toolWidgets` (por asistente). El campo de instrucciones para la respuesta se llama **`responseInstructions`** (no `instructions`) para no confundirlo con las `instructions` del asistente ni con instrucciones de ejecución de la tool; aplica al system prompt de la respuesta final y nunca cambia los datos. El antiguo `instructions` dentro de `toolWidgets` se rechaza con error de migración indicando `responseInstructions`. Forma de valor para built-ins con widget por defecto: `{ component?: string; responseInstructions?: string; modelOutput?: 'full' | 'confirmation' }`; para tools custom: `{ component: string; responseInstructions?: string; modelOutput?: 'full' | 'confirmation' }` o string shorthand:
  - Para una built-in con widget por defecto, `component` es opcional; si solo se indica `responseInstructions` o `modelOutput`, se conserva el widget por defecto.
  - El atajo string (`'/src/Widget.svelte'`) o `{ component }` sobre una built-in sustituye solo el componente y conserva instrucción y `modelOutput` por defecto; `{ component, responseInstructions }` sustituye componente e instrucción.
  - Para una tool custom sin widget por defecto (`weather`), `component` sigue siendo obligatorio; sin `responseInstructions` usa la instrucción genérica de widget; `modelOutput` omitido equivale a `'full'`.
  - **`modelOutput` (default `'full'`)** es independiente de `responseInstructions`:
    - `'full'`: no añade ningún override de representación del modelo. Si la tool define su propio `toModelOutput`, el modelo recibe ese resultado; si no, recibe el output original. El widget sigue recibiendo el output original.
    - `'confirmation'`: solo en el chat con UI, sustituye el resultado que verá el modelo por el texto compacto de confirmación del widget (construido con la tool y la instrucción de widget); **ignora el `toModelOutput` propio de la tool en esa ruta concreta** y el modelo no recibe datos. No debe usarse con instrucciones que dependan de los datos (p. ej. “si hay 2 ciudades, menciona la temperatura”).
    - `responseInstructions` por sí sola nunca corta ni modifica el output: solo guía el system prompt.
    - `responseInstructions` y `modelOutput` son configuración server-side; no se serializan al descriptor `admin.chat` (solo los component paths y disabled).
  - `toolWidgets.<builtin>: false` desactiva el widget por defecto y vuelve al chip genérico; no se aplican instrucción de widget ni confirmación, **pero el `toModelOutput` propio de la tool sigue aplicándose**. El descriptor `admin.chat` representa los overrides custom (`toolWidgets: Record<string, string>`) y los deshabilitados (`disabledToolWidgets?: string[]`), de forma retrocompatible; `isCompatibleAdminChatDescriptor` valida ambos.
  - Si una ruta de override no se resuelve en `importMap`, se registra warning y se cae al widget por defecto de la built-in si existe; para una tool custom se cae al chip genérico.
- **R9.5** Separación de capas (contrato de precedencia):

  | Contexto | `tool.toModelOutput` | `modelOutput` del widget | Lo que recibe el modelo | Lo que recibe la UI/widget |
  | --- | --- | --- | --- | --- |
  | Sin widget / `toolWidgets: false` | No existe | N/A | Output original | Output original (chip genérico) |
  | Sin widget / `toolWidgets: false` | Existe | N/A | Resultado de `tool.toModelOutput` | Output original |
  | Widget activo (default u override) | No existe | `'full'` (default) | Output original | Output original |
  | Widget activo (default u override) | Existe | `'full'` (default) | Resultado de `tool.toModelOutput` | Output original |
  | Widget activo | No existe | `'confirmation'` | Confirmación del widget + instrucción | Output original |
  | Widget activo | Existe | `'confirmation'` | Confirmación del widget (ignora `toModelOutput`) | Output original |
  | Jobs / servidor / `resolveFlexiTools` sin capa UI | Existe | N/A (sin widget) | Resultado de `tool.toModelOutput` | N/A / output original de la tool |
  | Jobs / servidor sin capa UI | No existe | N/A (sin widget) | Output original | N/A |

  Conjunto efectivo de widgets (defaults de built-ins `content_*` habilitadas ∪ overrides − `false`) alimenta solo la capa de chat con UI: render en `ChatPanel`/`ChatMessage`, instrucciones de presentación del system prompt y, únicamente con `modelOutput: 'confirmation'`, el override `withWidgetModelOutput`.
- **R9.6** **Sin UI no hay widgets, instrucciones de widget ni confirmación; pero el `toModelOutput` de la tool sí se respeta.** En jobs/servidor (`createFlexiAgent`, `resolveFlexiTools`, tools usadas fuera del chat con UI): no se inyectan instrucciones por defecto ni personalizadas de widget, no se aplica `modelOutput: 'confirmation'` y no hay componente widget; el modelo recibe lo que produzca la propia tool (su `toModelOutput` si existe, o su output original si no). El mismo `content_find` puede mostrar tabla en el chat Admin con `modelOutput: 'full'` y recibir en el modelo su `toModelOutput` compacto; en un job recibe exactamente ese mismo `toModelOutput` (o el raw si la tool no lo define) sin instrucción de widget. `adminTools` ni siquiera existen fuera del puente UI/Admin.
- **R9.7** Los widgets por defecto no alteran el contrato de tool ni la salida de `execute`; solo transforman su presentación y, cuando `modelOutput: 'confirmation'`, la representación enviada al modelo en el chat con UI. Deben compilar SSR y cliente, y su ausencia (tool deshabilitada o sin widget) mantiene el chip genérico actual.
- **R9.8** Tests: paridad de claves default servidor/UI; precedencia default→override→chip; override solo `responseInstructions`/`modelOutput`/`component`; `false`/disabled; fallback con ruta missing; instrucciones por defecto distintas por tool; **default `modelOutput: 'full'` respeta el `toModelOutput` propio de la tool (y si no existe, el output original)**; **`modelOutput: 'confirmation'` ignora el `toModelOutput` propio y no envía datos al modelo**; `responseInstructions` no modifica el output; **`toolWidgets: false` no desactiva el `toModelOutput` de la tool**; **en jobs/servidor el `toModelOutput` propio se aplica sin instrucciones ni confirmación de widget**; compilación SSR/cliente de componentes por defecto.

## Definition of Done

- [x] R1: configuración, defaults, scopes y validación de `contentTools` implementados y testeados.
- [x] R2: tools `content_*` de lectura por defecto, con Local API y access control (`overrideAccess: false`, `user`, `req`), límites y tests.
- [x] R3: tools `content_*` de escritura/borrado opt-in, con aprobación de usuario y bloqueo explícito si no hay flujo de aprobación.
- [x] R4: `adminTools` plano, solo Admin, con client tools y puente de contexto/ejecución; defaults y dirty guard.
- [x] R5: composición ToolSet, colisiones, `toolWidgets` sobre built-ins, uso en chat y jobs.
- [x] R6: filtrado de campos sensibles, límites, errores seguros y auditoría verificados por tests.
- [x] R7: docs de usuario, ejemplo en template y compatibilidad de descriptor/host.
- [x] R8: suites, typechecks y build en verde; `spec.md`/`plan.md`/`tasks.md`/`specs/README.md` actualizados en el mismo commit.
- [x] R9: widgets por defecto en `@flexicms/ai-ui` sin config, instrucciones por defecto en manifiesto compartido, overrides/`responseInstructions`/`modelOutput` (`full` default o `confirmation`)/`false` con precedencia y fallback, separación del `toModelOutput` propio (siempre activo salvo confirmación en chat UI, nunca desactivado por `toolWidgets: false`) y omisión de widgets/instrucciones/confirmación en jobs/servidor; tests de paridad, tabla de precedencia y compilación.

## Fuera de alcance

- Tools genéricas de `sendEmail` o `jobs_queue` (pueden ser opt-in específicas en otra spec/plugin).
- Escritura o borrado bulk (`where`) en `content_*`; quedan para una futura spec con auditoría específica.
- Un catálogo automático de tools para plugins de terceros (Stripe, Messages, etc.).
- Asistente público `site` y su política de acceso/UX (la factoría `contentTools` se diseña reutilizable, pero esta spec se limita a `assistants.admin` y jobs).
- Edición de configuración, permisos, usuarios o colecciones desde el chat.
- Historial/persistencia de conversaciones (los widgets por defecto de las built-ins sí están en el alcance de R9).

