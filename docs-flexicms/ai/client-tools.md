# AI — Client tools y UI (`@flexicms/ai-ui`)

## `defineClientTool`

Una client tool es un contrato isomorfo sin `execute` en servidor:

```ts
import { z } from 'zod';
import { defineClientTool } from '@flexicms/ai';

export const setThemeColorsTool = defineClientTool({
  name: 'set_theme_colors',
  description: 'Cambia el color primario de la página actual.',
  input: z.object({ primary: z.string().min(1) }),
  scope: 'site',
});
```

El servidor incluye la definición en las tools del modelo (sin `execute`). El host registra el handler en el navegador; un mismo nombre puede tener handlers distintos en Admin y en la web.

## `createFlexiChat`

```ts
import { createFlexiChat } from '@flexicms/ai-ui';
import { setThemeColorsTool } from './ai/client-tools';

const chat = createFlexiChat({
  endpoint: '/api/ai/chat',
  credentials: 'same-origin',
  context: () => ({ url: window.location.pathname }),
  tools: {
    set_theme_colors: {
      definition: setThemeColorsTool,
      handler: (input) => {
        document.documentElement.style.setProperty('--site-primary', input.primary);
        return { applied: true };
      },
    },
  },
  onError: (error) => console.error(error),
});
```

- Envuelve `Chat` de `@ai-sdk/svelte` con `DefaultChatTransport`; el body enviado es `{ id, messages, context? }`.
- `tools` acepta handlers sueltos o `{ definition, handler }`; con `definition` se validan los args con Zod.
- `onToolCall` valida args, ejecuta el handler (sync/async) y llama a `addToolOutput` con `state: 'output-available'` o `'output-error'` con texto seguro. Las tools de servidor (`content_*`, etc.) no se tratan como client tools sin handler: se espera a su `tool-output-available` del stream; si una client tool sin handler sigue sin resultado al terminar el stream, se envía entonces el error controlado para que el loop continúe.
- `sendAutomaticallyWhen` combina `lastAssistantMessageIsCompleteWithToolCalls` y `lastAssistantMessageIsCompleteWithApprovalResponses`.
- Expone `messages`, `status`, `error`, `sendMessage`, `stop`, `regenerate`, `setMessages`, `addToolOutput`, `addToolApprovalResponse` y `dispose`.
- `id` se genera como UUID si no se pasa; sirve como id de conversación para el historial.

## `admin_set_form_fields` (built-in del Admin)

En la superficie `admin`, `@flexicms/astro` registra la única client tool built-in:

```json
{
  "changes": [
    { "path": "title", "value": "Nuevo título" },
    { "path": "seo.title", "value": "SEO" },
    { "path": "gallery.0.url", "value": "/nueva.jpg" }
  ]
}
```

- No persiste: aplica cada `{ path, value }` sobre el `draft` reactivo del formulario abierto usando el `updateDraftPath(path, value)` real de `DocForm.svelte`.
- Acepta los paths del formulario: groups con nombre, `tabs` con nombre, arrays/bloques con índice numérico (`gallery.0.url`) y limpia `fieldErrors[path]`/`submittedErrors[path]`; el formulario queda dirty hasta guardar/descartar.
- Valida todos los paths antes de aplicar (lote atómico). Rechaza campos de sistema (`id`, `createdAt`, `updatedAt`, `deletedAt`, `_status`), `join`/`ui`, índices fuera de rango y paths desconocidos; si algo falla no aplica ninguno.
- Las islas `AdminChat` y `DocForm` no comparten contexto Svelte: `DocForm` registra el puente (`registerDocFormBridge`) en `onMount` y lo libera al desmontar (`GlobalView` lo hereda al montar `DocForm`). Sin formulario montado (p. ej. en el Dashboard) la tool devuelve error seguro.
- El puente expone también el `locale` activo (`getLocale`) y `flushDraft`: `AdminChat` los usa para enviar `context.locale` y persistir el borrador pendiente antes de mandar el mensaje al asistente. El contexto del chat (`context.formMounted`) permite al host/endpoint saber si hay formulario montado.

## Componentes y snippets

`ChatPanel` compone `ChatHeader`, `ChatMessages` (lista `role="log"` + `aria-live="polite"` con autoscroll), `ChatMessage` y `ChatComposer`. `ChatMessage` renderiza las partes de `UIMessage`:

- `text`: burbuja del usuario o asistente, actualizada en streaming. Los mensajes del asistente renderizan Markdown de forma segura con `markdown-it` (`html: false`, enlaces con `target="_blank"`/`rel="noopener noreferrer"` y esquemas peligrosos bloqueados); pasa `markdown={false}` a `ChatPanel`/`ChatMessages`/`ChatMessage` para volver a texto plano. También se exporta `renderMarkdown(text)`.
- `reasoning`: bloque colapsable (`ChatReasoning`) con indicador animado mientras el modelo razona y texto en streaming al desplegarlo; las etiquetas son `labels.loading` y `labels.reasoning`.
- parts `tool-*` / `dynamic-tool`: bloque de tool con estado (`input-streaming`, `input-available`, `output-available`, `output-error`, `approval-requested`, `approval-responded`, `output-denied`) y botones Aprobar/Denegar cuando corresponde.
- Mientras el asistente espera el primer token o el siguiente paso (sin texto, reasoning ni tool en streaming visible), `ChatPanel` muestra un único punto pulsante (`--fc-chat-loading-dot`, animación `pulse`) como loading discreto; desaparece en cuanto hay contenido visible.
- Snippets opcionales `tool` y `approval` permiten reemplazar el render por defecto en cada host:

```svelte
<ChatPanel
  title="Asistente"
  messages={chat.messages}
  status={chat.status}
  error={chat.error}
  onsend={(text) => chat.sendMessage({ text })}
  onstop={() => chat.stop()}
  onapprove={(approvalId, approved) => chat.addToolApprovalResponse({ id: approvalId, approved })}
  labels={{ toolCall: 'Herramienta', approve: 'Aprobar', deny: 'Denegar' }}
/>
```

### Composer y accesibilidad

- `contenteditable` con `role="textbox"`, `aria-multiline="true"`, `aria-label` desde placeholder; crece hasta `max-height` con scroll; pegar solo texto plano; `Enter` envía, `Shift+Enter` nueva línea; respeto a IME (`isComposing`); botón enviar deshabilitado sin texto; foco de vuelta al composer tras enviar.
- Mientras el stream está activo (`status: submitted | streaming`) el composer se deshabilita y aparece el botón Detener con `onstop`.
- Tokens `--fc-chat-*` con fallbacks; `@flexicms/ai-ui/styles.css` es opcional. El paquete no depende de `@flexicms/translations`, `@flexicms/astro` ni del tema del Admin: todas las etiquetas llegan por props (`labels`, `title`, `placeholder`, `sendLabel`, `messagesLabel`).
- En el Admin, `AdminChat` mapea los tokens a `--admin-*`/`--theme-*` y las etiquetas a las claves i18n de `@flexicms/translations` (`en`/`es`/`ca`/`fr`).

## Ejemplo de tool custom

La definición `setThemeColorsTool` y su handler de DOM están en `templates/basic` (`src/ai/client-tools.ts`, `src/components/SiteChat.svelte`, `src/pages/website/staff/chat.astro`). El mismo contrato sirve para una tool de un editor visual, cambiar el tema o actuar sobre el estado del host sin tocar el servidor.
