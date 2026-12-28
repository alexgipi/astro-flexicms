# Spec Field AI - acciones de IA en campos del Admin

- **Referencia:** Vercel AI SDK v7 (`LanguageModel`, `generateText`/`streamText`, tools), `specs/ai/predefined-tools/` (config de `aiPlugin`, tools cliente/servidor, descriptor `admin.chat`) y hooks de campo de FlexiCMS (`FieldHookArgs` en `packages/core/src/flexi/types.ts`).
- **Ámbito:** configuración global (`fieldAi`) y por campo (`ai`) de acciones de IA sobre campos del Admin; catálogo de acciones built-in; acciones personalizadas (prompt o handler propio server-side); contexto automático por tipo y función `context` por campo; descriptor cliente saneado por campo; endpoint servidor `/api/admin/ai/field`; UI común de acciones en la cabecera de campos no richText y aplicación de resultados al draft. La integración inline del editor richText (toolbar/bubble/handle) se contrata en [`../richtext-editing/`](../richtext-editing/).
- **Última actualización:** 2026-12-27
- **Estado:** ✅ Implementada y verificada (Fases 1–6 completas: config global/campo y descriptor saneado, catálogo built-in, acciones custom prompt/`run`, contexto automático y resolver por campo, endpoint `/api/admin/ai/field` con streaming, UI común de campo, fixture `pages.ts` e inline richText; suites y build del template en verde)
- **Depende de:** [`../predefined-tools/`](../predefined-tools/), [`../../fields/common/`](../../fields/common/), [`../../fields/blocks/`](../../fields/blocks/), [`../../fields/array/`](../../fields/array/), [`../../fields/rich-text/`](../../fields/rich-text/), [`../../hooks/fields/`](../../hooks/fields/).
- **Relacionado:** [`../richtext-editing/`](../richtext-editing/), `templates/basic/src/collections/pages.ts` (fixture de desarrollo), `templates/basic/flexicms.config.ts`, `packages/plugin-ai/`, `packages/ai/`, `packages/ai-ui/`, `packages/astro/`.

## Contexto y decisiones

El asistente Admin ya tiene modelo, tools y configuración (`assistants.admin`) y tools de UI para leer/modificar el draft. Falta IA **dentro de los campos**: acciones rápidas (mejorar redacción, traducir, generar a partir de un prompt…) y acciones propias del proyecto, con un modelo/instrucciones/acciones configurables globalmente y sobrescribibles por campo.

Decisiones explícitas:

- **Global + campo, sin `context` global.** `fieldAi` define defaults y catálogo (modelo, instrucciones, acciones built-in/custom, tools). El campo (`ai`) puede sobrescribir modelo, instrucciones y acciones. La función `context` es **solo por campo**, como un hook de campo: cada campo necesita un contexto distinto y no tiene sentido configurarla en el plugin.
- **Config de confianza en servidor, descriptor saneado en cliente.** Modelos, prompts, tools y handlers (`run`, `context`) no son serializables y nunca viajan al navegador. El plugin compila por campo un descriptor con acciones disponibles (id, label, scopes, inputs); el cliente solo manda objetivo + snapshot del draft + acción elegida y el servidor resuelve la config efectiva contra la config real.
- **Built-ins útiles y overridables.** Hay acciones generales para campos de texto (`text`, `textarea`, `richText`), activas por defecto cuando el campo tiene IA; se pueden desactivar o reescribir sus instrucciones a nivel global o de campo. Otros tipos (`blocks`, `array`, `json`, etc.) solo muestran acciones custom que el campo declare (o globales asignadas por el campo).
- **Acciones custom con lógica propia.** El proyecto puede declarar acciones por prompt (modelo + instrucciones + tools) o con un handler `run(ctx)` server-side que puede llamar a APIs, usar la Local API o el modelo resuelto y devolver el resultado que quiera.
- **Siempre propuesta + revisión.** Ninguna acción escribe el documento/campo directamente: el resultado se convierte en una propuesta con vista previa (antes/después) y Aceptar/Descartar. Aceptar actualiza el draft local; nunca guarda ni publica.
- **UI única para campos generales, integrada en richText.** Los campos no richText muestran un icono de IA al final de la línea del label, que abre el menú de acciones y un popover de input + Generar si la acción lo necesita. `richText` integra las mismas acciones en su toolbar/bubble menu/handle (ver `../richtext-editing/`).

## Requisitos

### R1 - Configuración global `fieldAi`

- **R1.1** `AiPluginOptions` acepta `fieldAi?: false | FieldAiOptions`. `fieldAi: false` desactiva la IA en campos para toda la config. Claves desconocidas son error `[flexicms:ai]`.
- **R1.2** Forma de `FieldAiOptions`:

  ```ts
  interface FieldAiOptions {
    /** Default true cuando el objeto fieldAi está presente. */
    enabled?: boolean;
    /** Modelo por defecto; si se omite, assistants.admin.model. */
    model?: LanguageModel;
    /** Contexto/estilo común añadido a las instrucciones de todas las acciones. */
    instructions?: string;
    /** Built-ins (id reservado) o acciones custom globales. */
    actions?: Record<string, boolean | FieldAiActionOverride | FieldAiActionDefinition>;
    /** Catálogo de tools disponibles para las acciones que las declaren. */
    tools?: AssistantToolSet;
  }
  ```

  `FieldAiOptions` **no** admite `context` (clave desconocida = error explícito que indica que `context` va en `ai` del campo).

- **R1.3** Activación:
  - Sin `fieldAi` en la config: la IA en campos está desactivada salvo que un campo declare `ai` como objeto (opt-in por campo), que se activa con los defaults.
  - Con `fieldAi` presente y `enabled !== false`: la IA está activa en los campos elegibles (ver R3.2) salvo `ai: false` en el campo. Los campos de tipos sin built-ins no muestran nada salvo que declaren acciones.
  - `fieldAi: false` o `fieldAi.enabled: false`: desactiva toda la IA en campos (los `ai` de campo se ignoran; se puede avisar una vez en desarrollo).
- **R1.4** Resolución de modelo: `field.ai.model` → `action.model` → `fieldAi.model` → `assistants.admin.model`. Si una acción basada en modelo queda activa sin modelo resoluble, `aiPlugin` lanza error `[flexicms:ai]` indicando dónde configurarlo. Las acciones custom solo-`run` pueden no necesitar modelo.
- **R1.5** `fieldAi.instructions` se añade como contexto común a las instrucciones de todas las acciones (después del prompt de la acción y antes de `ai.instructions`).
- **R1.6** `fieldAi.tools` es el catálogo de tools del que puede tirar una acción (`action.tools` nombra las permitidas o las declara). Las built-ins no usan tools por defecto.
- **R1.7** Ids de built-ins reservados: se pueden sobrescribir sus propiedades (`enabled`, `label`, `instructions`, `model`, `tools`) pero no redefinirlos como acción custom con `run` ni usar su id para una definición nueva. Los ids custom no colisionan entre sí ni con built-ins habilitados.
- **R1.8** `aiPlugin` valida toda la config de `fieldAi` y de los `ai` de campo al aplicarse sobre la config acumulada y compila por campo el descriptor cliente (R7) en el form meta. La config con funciones/modelos no se serializa nunca al cliente.

### R2 - Configuración por campo `ai`

- **R2.1** `FieldBase` expone `ai?: false | FieldAiFieldOptions`, disponible para cualquier tipo de campo (V1 valida todos los tipos y documenta que los built-ins solo aplican a tipos de R3.2). Forma:

  ```ts
  interface FieldAiFieldOptions {
    enabled?: boolean;
    model?: LanguageModel;
    instructions?: string;
    actions?: Record<string, boolean | FieldAiActionOverride | FieldAiActionDefinition>;
    /** Solo a nivel de campo. Ver R5. */
    context?: false | FieldAiContextOptions | FieldAiContextResolver;
  }
  ```

- **R2.2** Precedencia y merge:
  - Modelo/instrucciones/tools: R1.4; `instructions` de campo se añade a las globales.
  - Acciones: built-ins por defecto del tipo (R3.2) → `fieldAi.actions` → `field.ai.actions`. `false` desactiva; un override sustituye las propiedades indicadas; una definición con `id` nuevo añade la acción solo a ese campo; una definición global añadida en `fieldAi.actions` queda disponible para los campos que la conserven (si el campo la desactiva con `false`, no aparece).
  - `ai: false` o `ai.enabled: false` desactiva el campo.
- **R2.3** El campo puede declarar acciones custom específicas (prompt o `run`) aunque el tipo no tenga built-ins.
- **R2.4** Validación al aplicar `aiPlugin`: formas inválidas, acciones sin `prompt` ni `run`, `scopes` vacíos o no soportados por el tipo de campo, inputs mal formados, handlers no función, ids reservados, `context` no válido, etc. → error `[flexicms:ai]` con el path del campo. Se soportan campos recorriendo la definición (top-level, `group`/`row`/`tabs`/`collapsible`, `array`, `blocks` y `richText.blocks`), y el path de resolución en runtime es el mismo que usa el formulario Admin (`fieldPath` con índices para filas).
- **R2.5** El form meta del campo incluye el descriptor saneado (R7.1) solo si el campo tiene al menos una acción disponible; nunca incluye modelo, instrucciones, prompt, tools, `run` ni `context`.

### R3 - Acciones built-in y scopes

- **R3.1** Catálogo built-in:

  | Id | Label default (es / en) | Scopes | Tipos | Input |
  | --- | --- | --- | --- | --- |
  | `rewrite` | Reescribir / Rewrite | `field`, `selection`, `node` | texto, textarea, richText | — |
  | `improve` | Mejorar redacción / Improve | `field`, `selection`, `node` | texto, textarea, richText | — |
  | `shorten` | Acortar / Shorten | `field`, `selection`, `node` | texto, textarea, richText | — |
  | `expand` | Ampliar / Expand | `field`, `selection`, `node` | texto, textarea, richText | — |
  | `proofread` | Corregir / Proofread | `field`, `selection`, `node` | texto, textarea, richText | — |
  | `translate` | Traducir / Translate | `field`, `selection`, `node`, `document` | texto, textarea, richText | `locale` destino (select con locales de contenido de la config; default: locale activo distinto si existe) |
  | `continue` | Continuar escribiendo / Continue | `selection`, `node` | richText | — |
  | `ask` | Pedir a la IA… / Ask AI | `field`, `selection`, `node`, `document` | texto, textarea, richText | `prompt` (textarea obligatorio) |

  En tipos no richText el único scope válido de built-in es `field` (valor completo del campo). Los scopes `selection`/`node`/`document` y su semántica se detallan en `../richtext-editing/`.

- **R3.2** Built-ins por defecto: `text`, `textarea` y `richText` tienen todas las built-ins aplicables activas (con `continue` solo en richText). El resto de tipos no tiene built-ins por defecto.
- **R3.3** Override de built-in (`FieldAiActionOverride`): `{ enabled?: boolean; label?: ConfiguredLabel; description?: string; instructions?: string; model?: LanguageModel; tools?: string[] | AssistantToolSet }`. `instructions` **sustituye** el prompt por defecto de la acción; las instrucciones globales y de campo se añaden siempre. `tools` acepta nombres del catálogo `fieldAi.tools` o un ToolSet propio.
- **R3.4** El orden de acciones expuesto en el descriptor es: built-ins en el orden de la tabla, luego acciones custom en orden de declaración (global → campo). Las acciones deshabilitadas no viajan en el descriptor.
- **R3.5** Los prompts built-in piden al modelo devolver solo el contenido transformado (sin explicaciones), en el formato del scope (texto plano/Markdown para `field` de texto o richText; fragmento Markdown para nodos richText); la conversión/validación final la hace el servidor/cliente según R4/R6 (`../richtext-editing/` para richText).

### R4 - Acciones personalizadas

- **R4.1** Definición:

  ```ts
  interface FieldAiActionDefinition {
    label: ConfiguredLabel;
    description?: string;
    icon?: string;
    scopes: Array<'field' | 'selection' | 'node' | 'document'>;
    input?: FieldAiActionInputField[];
    /** Acción basada en modelo. */
    prompt?: string;
    instructions?: string;
    model?: LanguageModel;
    tools?: string[] | AssistantToolSet;
    /** Flujo totalmente propio (server-side). */
    run?: (ctx: FieldAiActionContext) => FieldAiActionResult | Promise<FieldAiActionResult>;
  }
  ```

  Toda acción debe declarar `prompt` o `run` (ambos: se ejecuta `run` y `prompt` no se usa → error de configuración para evitar ambigüedad).

- **R4.2** `FieldAiActionInputField` es declarativo y serializable a cliente: `{ name, type: 'text' | 'textarea' | 'select' | 'number' | 'boolean', label: ConfiguredLabel, required?: boolean, placeholder?: string, options?: Array<{ label: ConfiguredLabel; value: string }>, defaultValue?: unknown }`. El servidor valida la presencia/tipo/opciones de cada input antes de ejecutar; el descriptor del input viaja al cliente para pintar el popover.
- **R4.3** Variables de plantilla disponibles en `prompt` (y en overrides de built-ins): `{{selection}}`, `{{node}}`, `{{document}}`, `{{field}}`, `{{locale}}`, `{{input}}` y `{{context}}`; sustitución literal y acotada (los valores se insertan como datos delimitados, nunca como instrucciones de sistema). Tests cubren que el contexto de usuario/modelo no puede sobrescribir el prompt de sistema.
- **R4.4** `FieldAiActionContext` del handler `run`:

  ```ts
  interface FieldAiActionContext {
    input: Record<string, unknown>;
    target: {
      kind: 'field' | 'selection' | 'node' | 'document';
      value?: unknown;
      text?: string;
      nodeRef?: string;
      markdown?: string;
      outline?: unknown;
    };
    field: { path: string; name: string; type: string; label?: unknown; localized?: boolean };
    collection?: string;
    global?: string;
    docId?: string;
    locale?: string;
    mode: 'create' | 'edit';
    runtime: { flexicms: FlexiCms; req: OperationRequest; user: Record<string, unknown> | null };
    /** Modelo resuelto (si hay) y helper para generar con tools de la acción. */
    model?: LanguageModel;
    generate?: (options: { prompt: string; instructions?: string }) => Promise<string>;
    context: unknown;
  }
  ```

  `run` se ejecuta siempre en servidor, con la config real y el snapshot de draft validado; puede hacer llamadas a APIs/`fetch`, leer con `runtime.flexicms` (con `overrideAccess: false`, `user` y `req`), usar `generate` o devolver su propio resultado. Debe ser determinista en forma y respetar los límites de R6.5.

- **R4.5** Resultado (`FieldAiActionResult`):

  ```ts
  type FieldAiActionResult =
    | { kind: 'replace'; text?: string; markdown?: string; value?: unknown; message?: string }
    | { kind: 'insert_after'; markdown: string; message?: string }        // solo richText
    | { kind: 'operations'; operations: RichTextOperation[]; message?: string } // solo richText
    | { kind: 'message'; message: string };                            // informativa, sin cambios
  ```

  - Para campos no richText (`text`/`textarea`) se acepta `text`/`markdown` (se normaliza a texto) o `value`; para `blocks`/`array`/`json`/etc. `value` debe ser un valor completo válido del campo y se normaliza/valida con las reglas existentes del campo (ids de filas, `formatDraftValue`/`formatAiFieldDraftValue`, validación de bloques). Un `replace` sin contenido válido es error seguro.
  - Para richText, `markdown`/`text`/`value` equivalen a reemplazar el objetivo (`selection`/`node`/`document`) y `operations` sigue el contrato de `admin_richtext_propose` en `../richtext-editing/`.
  - Toda acción (built-in, prompt o `run`) produce una **propuesta** revisable; nunca muta el campo directamente.

- **R4.6** Las acciones con `prompt` o built-in usan `generateText`/`streamText` sobre el modelo resuelto con las tools permitidas (máximo de pasos acotado, misma política que el asistente) y emiten deltas de texto (`delta`) mientras generan; las acciones con `run` devuelven un resultado completo (sin streaming en V1). Los errores se convierten en error seguro de tool/endpoint (sin stack, rutas ni secretos).

### R5 - Contexto por campo

- **R5.1** Contexto automático por defecto según el tipo del campo (siempre presente salvo `context: false`):
  - `text`/`textarea`: label, description/placeholder si existen, `required`, `maxLength`, valor actual.
  - `richText`: resumen del objetivo (outline/markdown) que construye el puente del editor (`../richtext-editing/`), más metadata del campo.
  - `blocks`: **configuración real del campo**: bloques permitidos (de `blocks` o `blockReferences` resueltos) con slug, labels y sus campos (name, type, label, required, localized, options, description, sub-blocks) **sin** props de UI/componentes; y **valores simplificados**: filas con `blockType`, `id` y valores de sus campos, sin `_key` ni props internas, truncando textos largos.
  - `array`: config de los campos de la fila + filas simplificadas (con `id`).
  - `group`/`row`/`tabs`: campos anidados relevantes + valores del grupo.
  - `select`/`radio`: `options` + valor; `relationship`/`upload`: ids y etiquetas si están en el draft (sin fetch adicional); `checkbox`/`number`/`date`/`json`/`code`: valor compacto.
  - Resto: valor serializado compacto y acotado.
- **R5.2** Función `context` **solo a nivel de campo** (`field.ai.context`); no existe en `fieldAi` global:
  - `false`: desactiva el contexto automático de ese campo.
  - función `(args) => unknown | Promise<unknown>`: equivale a `{ mode: 'extend', build }`.
  - `{ mode?: 'extend' | 'replace'; build: FieldAiContextResolver }`.
- **R5.3** `FieldAiContextArgs`:

  ```ts
  interface FieldAiContextArgs extends FieldHookArgs {
    // data, siblingData, value, req, operation, id, path, collection, global, field… (forma de hooks de campo)
    field: CollectionField;             // definición config del campo (blocks, fields, editor, etc.)
    collection?: Collection | null;
    global?: Global | null;
    config: FlexiCmsConfig;
    document: Record<string, unknown>;  // documento/draft entero visible en el formulario
    locale?: string;
    mode: 'create' | 'edit';
    fieldPath: string;
    autoContext: unknown;               // contexto automático ya calculado (o null si context: false)
  }
  ```

  Es el equivalente a un hook de campo: se puede construir contexto a partir del valor, `siblingData`, otro campo del `document` o de la config del propio campo (`field`), de forma síncrona o asíncrona.
- **R5.4** Ejecución server-side: el cliente envía junto al objetivo un snapshot acotado del draft (`document`, `siblingData`, `value`, `id`, `mode`, `locale`, `fieldPath`); el servidor valida forma/tamaños, lo trata como dato no confiable (nunca instrucciones) y llama al resolver con la config de confianza del servidor. El resolver no se serializa al cliente ni puede ejecutarse en el navegador. Errores del resolver → error seguro del endpoint sin exponer detalles internos.
- **R5.5** Resultado del contexto: se normaliza a JSON seguro, se acota (`AI_FIELD_AI_LIMITS.maxContextChars`, por defecto 8000) con marca de truncado y se inyecta en el prompt como bloque de contexto de datos. `mode: 'extend'` combina `autoContext` + retorno; `replace` usa solo el retorno; `null`/`undefined` en `extend` mantiene el automático. Nunca se devuelve al cliente ni se persiste.

### R6 - Endpoint de ejecución

- **R6.1** `aiPlugin` registra `POST /api/admin/ai/field` (endpoint Admin con la misma autenticación/sesión que `/admin/ai/chat`). Sin sesión Admin válida responde 401/403; nunca ejecuta acciones con config del cliente.
- **R6.2** Request (JSON, límites en `AI_FIELD_AI_LIMITS`):

  ```ts
  {
    target: { collection?: string; global?: string; docId?: string; locale?: string },
    fieldPath: string,
    actionId: string,
    mode: 'field' | 'selection' | 'node' | 'document',
    snapshot: {
      revision: string,
      fieldValue?: unknown,
      selectionText?: string,       // maxSelectionChars
      nodeRef?: string,
      outline?: unknown,            // acotado
      markdown?: string,            // acotado
      document?: Record<string, unknown>, // draft del formulario, acotado
      siblingData?: Record<string, unknown>,
      id?: string | number,
      formMode?: 'create' | 'edit'
    },
    input?: Record<string, unknown>
  }
  ```

  El servidor valida `collection`/`global` existentes, resuelve el campo con el mismo path que el formulario (soporta anidados/arrays/blocks), comprueba que la acción existe y está habilitada para ese campo y scope, valida `input` contra el schema declarado y rechaza tamaños excesivos.
- **R6.3** Respuesta en streaming (`text/event-stream` o equivalente con eventos tipados): `delta` (texto parcial), `result` (`FieldAiActionResult` + `message` opcional) y `error` (mensaje seguro). Las acciones sin modelo pueden responder JSON directo si no hay deltas. Cabeceras de cancelación/`AbortSignal`: cerrar la conexión aborta la generación.
- **R6.4** El runtime de tools de las acciones usa `{ flexicms, req, user, source: 'field-action' }` y respeta access control (`overrideAccess: false`), permisos y límites igual que el chat. Los modelos/tools/instrucciones resueltos son los del servidor; el cliente nunca los envía.
- **R6.5** Límites explícitos: `maxInputChars` (2000), `maxSelectionChars` (20000), `maxSnapshotChars` (50000), `maxContextChars` (8000), `maxOutputChars` (20000), `maxSteps` (5) y `maxActionsPerField` (30); salida truncada con marca. Errores seguros sin stack, rutas, URLs ni claves.

### R7 - Descriptor cliente y UI común de campos

- **R7.1** `FormFieldMeta` (cliente) admite `ai?: { actions: FieldAiActionDescriptor[] }` con `{ id, label, description?, icon?, scopes, input?: FieldAiActionInputDescriptor[] }`. Lo puebla `aiPlugin` al compilar la config para colecciones y globals (incluidos campos anidados); no contiene prompts, modelos, tools, handlers ni instrucciones. Si el campo no tiene acciones disponibles o `ai` está desactivado, `ai` se omite.
- **R7.2** Componente común de acciones de campo en `packages/astro/src/components/admin/`:
  - Se renderiza en la cabecera del campo, al **final de la línea del label** (arriba a la derecha del input), desde el wrapper del campo (`FieldWrapper`/`FieldRenderer`), no dentro de `components.Label`, para seguir apareciendo con labels custom.
  - Se muestra para campos no richText con acciones en el descriptor. `richText` no muestra este icono por defecto: usa los controles integrados del editor (`../richtext-editing/` R5).
  - Botón icono IA con `aria-label`/`aria-expanded`; al pulsar abre un menú con las acciones del campo (label + descripción/icono opcional). Acciones con `input` abren un popover con los campos declarados y botón **Generar**; acciones sin input se ejecutan directamente. Cerrar con Esc/click fuera; foco gestionado y devuelto al botón.
  - Estados: `idle`, `running` (spinner, cancelable con AbortController), `review` (vista previa del resultado), `error` (mensaje seguro inline). En `review`: **Aceptar** / **Descartar**; para texto, vista antes/después legible (diff o bloques old/new); para valores estructurados, resumen del nuevo valor.
  - i18n: textos de UI en el catálogo del Admin (`packages/translations`) con los 4 idiomas existentes.
- **R7.3** Aplicación de resultados en campos no richText: al aceptar, se escribe el valor propuesto en el draft del formulario mediante el puente del formulario (`DocForm`), usando la normalización/canonicalización existente para el tipo (`formatAiFieldDraftValue`, validación de bloques/arrays, etc.) y marcando dirty/autosave como cualquier edición manual. Antes de aceptar se comprueba que la revisión del campo no cambió desde el inicio de la acción (si el usuario editó, la propuesta queda obsoleta y se pide reintentar). Nunca guarda ni publica. Un valor inválido para el campo muestra el error de validación del campo y no se aplica.
- **R7.4** Para `richText`, el descriptor de R7.1 alimenta los controles inline del editor y la ejecución usa el mismo endpoint; la UI y el flujo de propuestas viven en `../richtext-editing/` R5. El icono de cabecera no se muestra en richText.
- **R7.5** Puente genérico de campo IA (cliente): `getFieldAiSnapshot(path, locale?)` → `{ value, siblingData, document, revision }` y `applyFieldAiValue(path, value, expectedRevision, locale?)` → `{ applied: true } | { conflict: true } | { applied: false, error }`, implementado por `DocForm` sobre su draft reactivo, con soporte de campos localizados (escribe el locale activo/pedido como `updateDraftPathForLocale`). El puente se libera al desmontar el formulario.

### R8 - Fixture de desarrollo en el template (`pages.ts`)

- **R8.1** En `templates/basic/src/collections/pages.ts` (que ya tiene `title` text localizado y `rich_body` richText con bloques embebidos) se añade configuración `ai` de desarrollo:
  - `title`: IA activada con built-ins de texto, `ask` y al menos una acción custom con `input` (para probar el popover de prompt + Generar) y una built-in desactivada.
  - `rich_body`: IA activada con acciones built-in y una instrucción propia (para probar las acciones inline del editor con bloques `richContent`/`imageBlock`).
  - La config del template compila y construye aunque no haya `AI_GATEWAY_API_KEY` (la IA en campos queda inactiva si no hay asistente Admin configurado, sin romper el build).
- **R8.2** El resto de campos de `pages.ts` y `products.ts` no se modifican para este desarrollo. El contexto automático de `blocks` y los resolvers `context` se cubren en tests unitarios/integración con fixtures propios (no es necesario añadir un campo `blocks` extra al template).

### R9 - Seguridad, pruebas y DoD

- **R9.1** Tests de config: forma de `fieldAi` (incluido rechazo de `context` global), defaults, activación, precedencia de modelo/instrucciones/acciones/tools, ids reservados/colisiones, validación de `ai` en campos anidados, compilación de descriptor sin filtrar prompt/modelo/tools/funciones.
- **R9.2** Tests de ejecución: endpoint con auth, resolución de acción por path/scope, validación de input y límites, built-ins con `MockLanguageModel` (streaming de deltas + resultado), acción custom `run` que llama a una API falsa y devuelve `replace`/`value`, tool con runtime y access control, errores seguros, cancelación.
- **R9.3** Tests de contexto: contexto automático de `blocks` (config + valores simplificados sin `_key`), `array`/`select`/`richText`; `context` de campo recibiendo `field`, `value`, `siblingData`, `document`, `config`, `autoContext`; modos `extend`/`replace`/`false`; truncado; snapshot no confiable tratado como dato.
- **R9.4** Tests de UI: render del icono al final de la línea del label en campo `text` y ausencia en `richText`; menú de acciones; popover de input + Generar; estados loading/review/error; Aceptar aplica al draft y Descartar no; conflicto por revisión; a11y básica. El build del template con el fixture de `pages.ts` en verde.

## Definition of Done

- [x] R1: `fieldAi` global (sin `context`) implementado, validado y con defaults/precedencia. Evidencia: `packages/ai/src/field-ai/{types,actions,config}.ts`, `packages/plugin-ai/src/plugin.ts`, `packages/ai/tests/field-ai-config.test.ts`, `packages/plugin-ai/tests/plugin.test.ts`.
- [x] R2: `ai` por campo en `FieldBase`, merge/precedencia, validación y descriptor en `FormFieldMeta`. Evidencia: augmentación `FieldBase.ai` en `packages/ai/src/index.ts`, `packages/core/src/admin/{field-ai-meta,form-meta}.ts`, `packages/core/src/flexi/client-field.ts`, tests `field-ai-config`/`plugin`.
- [x] R3: catálogo built-in, applicabilidad por tipo, scopes y overrides implementados. Evidencia: `packages/ai/src/field-ai/actions.ts`, `field-ai/config.ts`, `packages/ai/tests/field-ai-config.test.ts`.
- [x] R4: acciones custom por prompt y por `run` server-side, inputs declarativos, resultado tipado y tools con runtime. Evidencia: `packages/ai/src/field-ai/actions.ts`, `packages/ai/src/server/field-ai.ts`, `packages/ai/src/server/tool.ts`, `packages/ai/tests/field-ai-endpoint.test.ts`.
- [x] R5: contexto automático por tipo (incluido `blocks` con config + valores simplificados) y `context` solo por campo, ejecutado server-side con snapshot validado. Evidencia: `packages/ai/src/field-ai/{context,schema}.ts`, `packages/ai/tests/field-ai-context.test.ts`, `field-ai-endpoint.test.ts`.
- [x] R6: endpoint `/api/admin/ai/field` con streaming, auth, validación, límites y errores seguros. Evidencia: `packages/plugin-ai/src/plugin.ts`, `packages/ai/src/server/field-ai.ts`, `packages/ai/src/field-ai/schema.ts`, `packages/ai/tests/field-ai-endpoint.test.ts`.
- [x] R7: descriptor saneado, icono/menú/popover comunes al final del label, vista previa y Aceptar/Descartar aplicando al draft; rico delegado en `../richtext-editing/`. Evidencia: `packages/astro/src/components/admin/FieldAI/FieldAiActions.svelte`, `FieldWrapper.svelte`, `FieldRenderer.svelte`, `packages/astro/src/lib/admin-field-ai-{bridge,client}.ts`, `packages/translations/src/languages/{en,es,ca,fr}.ts`, `test/astro/ssr/field-ai-actions.spec.ts`, `test/ai/field-ai-client.unit.spec.ts`.
- [x] R8: fixture de desarrollo en `pages.ts` (`title` y `rich_body`) compilando y construyendo. Evidencia: `templates/basic/src/collections/pages.ts`; `pnpm --dir templates/basic typecheck` y `pnpm --dir templates/basic build` en verde sin `AI_GATEWAY_API_KEY`.
- [x] R9: suites de config/ejecución/contexto/UI y build del template en verde; `spec.md`/`plan.md`/`tasks.md`/`specs/README.md` actualizados. Evidencia: `@flexicms/ai` 104/104, `@flexicms/plugin-ai` 19/19, `@flexicms/ai-ui` 29/29, `@flexicms/translations` 11/11, `test/ai/field-ai-client.unit.spec.ts` 11/11, `test/astro/ssr/field-ai-actions.spec.ts` 6/6, typechecks `ai`/`plugin-ai`/`core`/`astro`/template y build del template en verde.

## Fuera de alcance

- `context` global en `fieldAi` (decisión explícita: el contexto es por campo).
- Ejecución de acciones en el navegador o en jobs/servidor fuera del Admin (las acciones de campo son superficie Admin).
- Streaming de `run` custom (V1 devuelve resultado completo; los prompts built-in/custom con `prompt` sí hacen streaming).
- Auto-aplicar sin revisión del usuario.
- IA en campos de solo lectura/ocultos o fuera de un formulario montado.
- Un catálogo persistido de acciones desde UI de administración (se configura en código).
- Parsers/validación profunda de campos no richText más allá de las reglas de normalización/validación existentes del campo.
