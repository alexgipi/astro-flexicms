# AI — Seguridad y troubleshooting

## Seguridad

- **Solo administradores:** ambos endpoints exigen sesión admin de FlexiCMS (`req.user`). No hay modo anónimo ni chat público. Ocultar la UI no sustituye al guard del servidor.
- **Origin/CSRF:** en mutaciones (chat POST, borrado de historial) se rechaza con `403` un `Origin` que no sea el mismo ni esté en `config.cors`.
- **`no-store`:** respuestas de chat e historial (incluidos errores) llevan `Cache-Control: no-store`. La UI `site` no se renderiza en HTML cacheado/compartido.
- **Claves de proveedor:** viven solo en el entorno del servidor; nunca se escriben en `admin.chat`, logs, historial ni se envían al navegador. La entrada isomorfa `@flexicms/ai` no importa `streamText`, providers ni APIs de Node.
- **Tools acotadas:** sin `contentTools` no hay tools. `delete` no existe en V1. Allowlist de colecciones/globals/operaciones, validación de `where`/campos/operadores/`sort`/data/paths y `scope` por superficie.
- **Permisos reales:** las tools usan la Local API con el usuario de sesión y `overrideAccess: false` por defecto; se respetan hooks, access, field access, validación, locks y drafts/versions.
- **Aprobaciones firmadas:** `requiresApproval` pausa la tool con `toolApproval: 'user-approval'`; el servidor firma con `experimental_toolApprovalSecret` derivado de `config.secret`, así que un cliente no puede fabricar aprobaciones ni modificar argumentos.
- **Prompt injection / errores:** el contenido leído por tools es dato no confiable; no hay ejecución de código arbitrario ni editor de tools desde el Admin. Resultados truncados a 8.000 caracteres, errores de tool saneados y mostrados directamente en la caja de la tool (sin el prefijo genérico de fallo del stream) y redacción de secretos en historial. Los errores de proveedor/stream muestran el mensaje genérico con un desplegable «Ver detalles» saneado (HTTP/código/mensaje).
- **Rate limit:** por usuario y perfil (`requestsPerMinute`, default 20). El almacén por defecto es en proceso (ventana deslizante 60s): en despliegues multi-instancia cada instancia cuenta por separado. `createChatHandler({ rateLimitStore })` acepta un almacén enchufable (p. ej. Redis/tabla) con `consume(key, limit, windowMs)`.

## Troubleshooting

### `401` / `403` en el endpoint

- `401`: no llega sesión admin (`req.user`). Revisa la cookie/sesión de admin y, en `site`, que la página resuelva la sesión (o usa el puente de token).
- `403`: `Origin` distinto al del servidor y ausente en `config.cors`, o acceso denegado por access control de la tool.
- `404` en `/api/ai/chat`: falta `assistants.site` en `aiPlugin`.

### Falta la API key / error de proveedor

- El paquete del proveedor lee su variable (`OPENAI_API_KEY`, `GROQ_API_KEY`, `AI_GATEWAY_API_KEY`, ...). Si falta, la llamada al modelo falla y el stream devuelve un error enmascarado; el arranque de FlexiCMS no se rompe.
- Condiciona `aiPlugin(...)` a la variable de entorno en config si quieres desactivar por completo la UI/endpoints sin clave (ver `templates/basic`).
- Si el stream muestra `The AI assistant could not complete the request.`, pulsa **Ver detalles** en la caja de error para ver el status/código/mensaje saneado del proveedor. Verifica que el **ID del modelo** existe y está disponible para tu cuenta (los proveedores retiran modelos con frecuencia: p. ej. Groq devuelve `404 model_not_found` para `llama-3.3-70b-versatile`; usa uno vigente como `openai/gpt-oss-120b` o `openai/gpt-oss-20b`). En `templates/basic` puedes sobrescribirlo con `GROQ_MODEL`. Un `HTTP 429` con `rate_limit_exceeded` indica cuota/límite del proveedor (p. ej. Groq limita las peticiones por día en el plan gratuito).
- Comprueba también que la API key es válida y que el modelo soporta tool calling (necesario para `contentTools`/client tools).

### La UI del Admin no aparece

- `flexicmsConfig.admin?.chat` debe existir con `apiVersion: 1` y `endpoint` no vacío, y haber `currentUser`.
- El plugin solo escribe el descriptor si `assistants.admin` está configurado y `ui.enabled !== false`.
- El chat arranca cerrado si no hay cookie `flexicms-admin-chat-open`; pulsa el toggle del header.
- En dev SSR, `@flexicms/astro` incluye `@flexicms/ai-ui` en `ssr.noExternal` para compilar sus `.svelte`/runes.

### `admin_set_form_fields` falla

- Solo existe en la superficie `admin` y con un `DocForm`/`GlobalView` montado; en el Dashboard devuelve error seguro (`No document form is currently open`).
- El path debe ser válido para el formulario actual: sin campos de sistema/`join`/`ui`, índices de arrays existentes (`gallery.0.url`), groups con nombre (`seo.title`).
- Un lote con cualquier path inválido no aplica ningún cambio.

### Tool call colgada en el cliente

- Asegúrate de usar `createFlexiChat` (llama a `addToolOutput` sin await y configura `sendAutomaticallyWhen`). Si registras handlers manualmente, no esperes `addToolOutput` dentro de `onToolCall`.

### CORS / sesión entre orígenes (`site`)

- Añade el origen de la web a `config.cors`; usa `credentials: 'include'`; revisa `SameSite` de la cookie o implementa el puente de token firmado.
- El endpoint `site` siempre valida sesión y Origin en servidor.

### Serverless / timeouts

- El stream puede superar el timeout por defecto de la plataforma: ajusta el límite de duración de la función y reduce `maxSteps`/`maxInputChars`.
- La request propaga `AbortSignal` a `streamText` y tools; cancelar en cliente detiene el stream y no persiste el turno como completado.
- El rate limit en memoria no se comparte entre instancias serverless; inyecta un `rateLimitStore` externo si necesitas límite global.

### Historial

- Si no ves conversaciones, confirma `history.enabled: true` en el asistente y que el chat envía `id` (o usa la cabecera `X-FlexiCMS-AI-Conversation-Id`).
- La retención se ejecuta cuando alguien dispara el runner/scheduler de `jobs-queue` (CLI, endpoint, `autoRun`); un cron externo debe invocar `/api/flexicms-jobs/run` o `/api/flexicms-jobs/handle-schedules`.
- Las tablas internas se crean en `ensureSchema`; tras cambiar la config en producción ejecuta tus migraciones o el push de desarrollo.
