# AI — Superficie web (`site`)

La superficie `site` permite montar un asistente sobre la web del proyecto en **modo staff/editor visual**. Sigue siendo solo para administradores autenticados de FlexiCMS: no existe chat anónimo ni para usuarios finales.

## Configuración

```ts
// flexicms.config.ts
import { aiPlugin } from '@flexicms/plugin-ai';
import { contentTools } from '@flexicms/ai/server';
import { groq } from '@ai-sdk/groq';
import { setThemeColorsTool } from './src/ai/client-tools';

export const siteAiEnabled = Boolean(process.env.GROQ_API_KEY);

plugins: [
  ...(process.env.GROQ_API_KEY
    ? [
        aiPlugin({
          assistants: {
            site: {
              model: groq('openai/gpt-oss-120b'),
              endpoint: '/api/ai/chat', // opcional; debe empezar por '/api/'
              instructions: 'Eres un asistente de edición visual para personal del sitio.',
              tools: [
                ...contentTools({
                  collections: ['posts', 'pages'],
                  globals: ['site_settings'],
                  operations: ['find', 'findByID', 'count', 'getGlobal'],
                  scope: 'site',
                }),
                setThemeColorsTool,
              ],
              limits: { maxSteps: 4, requestsPerMinute: 10, maxInputChars: 2000 },
            },
          },
        }),
      ]
    : []),
]
```

## Endpoint

- `POST /api/ai/chat` (o el `endpoint` configurado; registrado bajo `/api` con el mismo handler que Admin).
- Exige sesión admin válida (`req.user` resuelto por el middleware de FlexiCMS): responde `401` sin sesión y `403` si el `Origin` no es el mismo ni está en `config.cors`.
- `Cache-Control: no-store`, stream UI del AI SDK, rate limit por usuario y límites del asistente.
- `@flexicms/astro` añade el prefijo `ai` a `RESERVED_API_PREFIXES` para que `/api/ai/*` no se interprete como colección.
- Sin `assistants.site` el endpoint no existe (`404`).

## UI y render condicional

- El launcher/chat **nunca** se renderiza en HTML cacheado o compartido: resuelve la sesión admin en servidor (o comprueba en cliente tras cargar) y monta la isla solo con usuario admin autenticado. En el ejemplo, la página `/staff/chat` fija `Cache-Control: no-store`, resuelve la sesión en middleware para esa ruta y solo renderiza `<SiteChat client:load />` si `currentUser && siteAiEnabled`.
- `ChatPanel`/`createFlexiChat` viven en la web del proyecto; el shell del Admin no se usa en `site`.
- Las client tools built-in de FlexiCMS no existen en `site`: cada proyecto registra las suyas con `defineClientTool` + `createFlexiChat` (por ejemplo `set_theme_colors` en `templates/basic`).
- Todo el texto/labels y los tokens `--fc-chat-*` los decide la web; no hay acoplamiento a i18n ni tema del Admin.

## Sesión en otro origen / despliegue

Si la web y el Admin/API de FlexiCMS están en orígenes distintos:

1. Configura `cors` en `flexicms.config.ts` con el origen de la web (el endpoint comprueba `Origin` contra el mismo origen o `config.cors`).
2. Usa `credentials: 'include'` en `createFlexiChat` y asegura cookies compatibles (`SameSite`/dominio común) o un puente de token admin firmado emitido por el backend de FlexiCMS y enviado por la web como credencial.
3. Mantén la comprobación de sesión en servidor: una web estática o cacheada no debe decidir por sí sola que el usuario es admin.
4. El backend de chat puede vivir en un proceso separado: consume `createChatHandler` expuesto por HTTP; el descriptor/endpoint no asume mismo proceso.

## Proveedores

- OpenAI: `pnpm add @ai-sdk/openai`, `OPENAI_API_KEY`.
- Groq: `pnpm add @ai-sdk/groq`, `GROQ_API_KEY`.
- Cualquier proveedor del AI SDK (Gateway, OpenAI-compatible, etc.) funciona pasando su instancia como `model`.

En `templates/basic` ambas integraciones están condicionadas a la variable de entorno: el build funciona sin claves y el plugin no se activa si faltan.
