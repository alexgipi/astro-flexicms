# AI — Asistentes para administradores

FlexiCMS incluye asistentes de IA **solo para administradores autenticados** en dos superficies:

- `admin`: chat dentro del panel `/admin`, con contexto de colección/documento/locale y tools sobre la Local API.
- `site`: chat montado en la web del proyecto en modo staff/editor visual (siempre con sesión de admin de FlexiCMS).

El motor es **Vercel AI SDK** (`ai`, `@ai-sdk/svelte` y los proveedores oficiales que instale el proyecto consumidor). FlexiCMS aporta la configuración opt-in, autenticación/permisos, tools con scope, UI Svelte reutilizable, integración con el shell del Admin e historial opcional.

## Paquetes

| Paquete | Rol |
| --- | --- |
| `@flexicms/ai` | Contratos isomorfos (`AdminChatDescriptor`, `defineClientTool`, schemas, `admin_set_form_fields`) y subpath `@flexicms/ai/server` (solo servidor: `defineTool`, `contentTools`, `createChatHandler`, historial). |
| `@flexicms/ai-ui` | Componentes Svelte 5 (`ChatPanel`, `ChatHeader`, `ChatMessages`, `ChatMessage`, `ChatComposer`), tokens `--fc-chat-*`, snippets de tools/aprobaciones y `createFlexiChat`. |
| `@flexicms/plugin-ai` | `aiPlugin(options)`: valida la configuración, escribe `admin.chat`, registra endpoints de chat/historial y el task de retención. |
| `@flexicms/astro` | Monta el chat del Admin en el shell de 3 columnas, toggle/cookie e i18n; los componentes web viven en el proyecto. |

## Inicio rápido (Admin + OpenAI)

Instala el proveedor en tu proyecto y configura la API key en el entorno del servidor:

```bash
pnpm add @ai-sdk/openai
```

```env
OPENAI_API_KEY=sk-...
```

```ts
// flexicms.config.ts
import { defineConfig } from '@flexicms/core/flexi';
import { aiPlugin } from '@flexicms/plugin-ai';
import { contentTools } from '@flexicms/ai/server';
import { openai } from '@ai-sdk/openai';

export default defineConfig({
  // ...
  plugins: [
    aiPlugin({
      assistants: {
        admin: {
          model: openai('gpt-4o-mini'),
          instructions: 'Eres el asistente interno de FlexiCMS.',
          tools: contentTools({
            collections: ['posts', 'pages'],
            globals: ['site_settings'],
            operations: ['find', 'findByID', 'count', 'update', 'getGlobal'],
          }),
          limits: { maxSteps: 6, requestsPerMinute: 20, maxInputChars: 4000 },
          ui: { suggestions: ['Lista los últimos posts'] },
        },
      },
    }),
  ],
});
```

Con `OPENAI_API_KEY` ausente el plugin no se activa si lo condicionas en config:

```ts
const plugins = [
  ...(process.env.OPENAI_API_KEY
    ? [aiPlugin({ assistants: { admin: { model: openai('gpt-4o-mini') } } })]
    : []),
];
```

## Cómo funciona

1. **Config opt-in:** sin `aiPlugin` (o con `enabled: false` / sin asistentes) el config efectivo no cambia: no hay endpoints, UI ni JS de chat en el Admin.
2. **Descriptor `admin.chat`:** el plugin escribe `{ apiVersion: 1, endpoint, suggestions? }` en `admin.chat`. Es puro dato serializable; el Admin solo monta la isla si existe un descriptor compatible y hay sesión.
3. **Tool loop:** el servidor usa `streamText` + `convertToModelMessages` + `stopWhen: isStepCount(maxSteps)` y devuelve un stream UI del AI SDK. Las tools de servidor usan la Local API con el usuario de la sesión (`overrideAccess: false`), respetando hooks, access, field access, locks y drafts.
4. **Streaming en el cliente:** `createFlexiChat` envuelve `Chat` de `@ai-sdk/svelte`, registra handlers de client tools y continúa el loop con `addToolOutput` + `sendAutomaticallyWhen`. La UI pinta texto y `reasoning` según llegan los deltas; el razonamiento se muestra en un bloque colapsable con indicador animado y se puede desplegar durante el streaming.
5. **Aprobaciones:** las tools de escritura se marcan con `requiresApproval`; el AI SDK pausa la llamada hasta la aprobación del usuario y las aprobaciones se firman con un secreto derivado de `config.secret`.
6. **Historial (opcional):** desactivado por defecto; al activarlo se persisten los turnos en colecciones internas ocultas, con endpoints propios (`visibility: 'own'`) y un job de retención.

## Shell del Admin

El chat del Admin ocupa la tercera columna del shell (`.admin-shell-chat`, 380px), con un toggle en el header que persiste `flexicms-admin-chat-open`. **Por defecto está cerrado** si no hay cookie. En móvil (`<= 720px`) se abre como drawer lateral. Si no hay descriptor `admin.chat` válido, el shell queda a dos columnas y no se emite la isla.

## Siguiente

- [Configuración y plugin](configuration.md)
- [Tools de servidor y catálogo `content_*`](tools.md)
- [Client tools y UI](client-tools.md)
- [Superficie web (`site`)](site.md)
- [Historial y retención](history.md)
- [Seguridad y troubleshooting](troubleshooting.md)
