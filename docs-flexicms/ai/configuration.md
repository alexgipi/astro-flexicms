# AI — Configuración y plugin

## `aiPlugin(options)`

```ts
import { aiPlugin } from '@flexicms/plugin-ai';

aiPlugin({
  enabled?: boolean,
  assistants: {
    admin?: {
      model: LanguageModel,          // openai('...'), groq('...'), gateway('...'), ...
      instructions?: string,
      tools?: AiConfiguredTool[],    // defineTool / defineClientTool / contentTools
      limits?: { maxSteps?: number; requestsPerMinute?: number; maxInputChars?: number },
      history?: { enabled?: boolean; retentionDays?: number; visibility?: 'own' },
      ui?: { suggestions?: string[]; enabled?: boolean },
    },
    site?: {
      model: LanguageModel,
      endpoint?: string,             // por defecto '/api/ai/chat', debe empezar por '/api/'
      instructions?: string,
      tools?: AiConfiguredTool[],
      limits?: { maxSteps?: number; requestsPerMinute?: number; maxInputChars?: number },
      history?: { enabled?: boolean; retentionDays?: number; visibility?: 'own' },
    },
  },
})
```

- **Opt-in:** `enabled: false` o sin asistentes devuelve el config intacto. `enabled: true` sin asistentes es error de validación.
- **Modelo:** cada asistente recibe una instancia del AI SDK. FlexiCMS no importa proveedores ni guarda claves: el proyecto gestiona `OPENAI_API_KEY`, `GROQ_API_KEY`, etc. en su entorno.
- **Validación:** errores con prefijo `[flexicms:plugin-ai]`: forma de opciones, modelo presente, límites numéricos positivos, nombres de tools válidos/únicos por perfil, `scope` compatible (`admin` solo en `assistants.admin`, `site` solo en `assistants.site`), historial (`visibility` solo `'own'`, `retentionDays` entero positivo) y endpoints válidos/sin colisión.
- **Defaults V1:** `maxSteps: 6`, `requestsPerMinute: 20`, `maxInputChars: 4000`, resultados de tool truncados a 8000 caracteres, `limit` de `content_find` 10 (máx. 20), `depth` máx. 2, `changes` máx. 50, retención de historial 90 días.

## Descriptor `admin.chat`

El plugin añade al config efectivo:

```ts
admin: {
  chat: {
    apiVersion: 1,
    endpoint: '/api/admin/ai/chat',
    suggestions: ['...'], // opcional
  },
}
```

Solo si `assistants.admin` está configurado y `ui.enabled !== false`. El descriptor es serializable y nunca contiene modelo, proveedor, tools, prompts ni secretos. `@flexicms/ai` augmenta `AdminConfig` con `chat?: AdminChatDescriptor`.

El Admin solo renderiza la isla si `isCompatibleAdminChatDescriptor(admin.chat)` (apiVersion `1` y endpoint no vacío) y hay `currentUser`. Una versión desconocida se trata como incompatible sin romper el panel.

## Endpoints registrados

| Superficie | Método y ruta | Notas |
| --- | --- | --- |
| `admin` | `POST /api/admin/ai/chat` | Fijo, bajo `/api` (registrado como `/admin/ai/chat`). |
| `site` | `POST /api/ai/chat` (o `assistants.site.endpoint`) | Debe empezar por `/api/`. |
| Historial `admin` | `GET /api/admin/ai/conversations`, `GET`/`DELETE /api/admin/ai/conversations/:id` | Solo si `admin.history.enabled`. |
| Historial `site` | `GET /api/ai/conversations`, `GET`/`DELETE /api/ai/conversations/:id` | Solo si `site.history.enabled`. |

El plugin comprueba colisiones contra endpoints de config, colecciones y globals.

## Camino manual (sin plugin)

El contrato de bajo nivel es público y versionado:

```ts
import { defineConfig } from '@flexicms/core/flexi';
import { createChatHandler } from '@flexicms/ai/server';
import { openai } from '@ai-sdk/openai';

export default defineConfig({
  admin: {
    chat: {
      apiVersion: 1,
      endpoint: '/api/admin/ai/chat',
    },
  },
  endpoints: [
    {
      path: '/admin/ai/chat', // URL pública: /api/admin/ai/chat
      method: 'post',
      handler: createChatHandler({
        surface: 'admin',
        model: openai('gpt-4o-mini'),
        instructions: 'Eres el asistente interno.',
      }),
    },
  ],
});
```

`createChatHandler` aplica guard de sesión admin, validación de Origin/CSRF, rate limit, validación de body/mensajes, límites, errores enmascarados y respuestas `Cache-Control: no-store`; incluye la client tool built-in `admin_set_form_fields` en la superficie `admin`.

## Request y respuesta del chat

```http
POST /api/admin/ai/chat
Content-Type: application/json
Cookie: flexicms-token=...   # sesión admin de FlexiCMS

{
  "id": "opcional-uuid-de-conversación",
  "messages": [ /* UIMessage[] del AI SDK */ ],
  "context": {
    "collection": "posts",
    "docId": "123",
    "global": "site_settings",
    "locale": "es",
    "url": "/admin/c/posts/123",
    "formMounted": true
  }
}
```

- Error JSON con `{ errors: [{ message }] }`: `400` body inválido, `401` sin sesión, `403` Origin/CSRF, `404` conversación ajena, `429` rate limit, `503` fallo interno.
- Éxito: stream UI del AI SDK (`Content-Type: text/event-stream`) con `Cache-Control: no-store`. Si el historial está activo se devuelve la cabecera `X-FlexiCMS-AI-Conversation-Id`.
- El `context` recibido se añade a las instrucciones del modelo como datos de la petición (colección, `docId`, global, locale, URL y `formMounted`), de modo que el asistente puede referirse al documento abierto y usar `content_findByID`/`content_update` o `admin_set_form_fields` sin volver a pedir el ID. Si la colección/global tiene drafts y hay formulario montado, se indica al modelo que use `draft: true` y el `locale` activo para leer/escribir el borrador que el usuario está editando. `AdminChat` además hace flush del borrador pendiente del formulario (`flushDraft`) antes de enviar el mensaje.
- Errores del proveedor dentro del stream se enmascaran (`The AI assistant could not complete the request.`); el `errorText` incluye tras un salto de línea un detalle diagnóstico seguro (status HTTP, código y mensaje saneado sin claves, URLs, rutas ni stack) que la UI muestra plegado en «Ver detalles».
- Una clave de proveedor ausente no rompe el arranque: la llamada al proveedor falla y el endpoint/stream responde con error enmascarado.
