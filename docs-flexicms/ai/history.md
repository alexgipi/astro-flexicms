# AI — Historial y retención

El historial está **desactivado por defecto** (`history.enabled: false`). Es una funcionalidad opt-in por asistente y se aplica tanto en `admin` como en `site`, compartiendo almacén y distinguiendo por `assistant`/`surface`.

## Activar

```ts
aiPlugin({
  assistants: {
    admin: {
      model: openai('gpt-4o-mini'),
      history: { enabled: true, retentionDays: 30, visibility: 'own' },
    },
  },
});
```

- `retentionDays` default `90`, entero positivo.
- `visibility` solo `'own'` en V1 (sin compartir entre administradores).
- Al activarlo, el plugin añade a `config.collections` dos colecciones internas ocultas y con access denegado en REST/Local API (`ensureSchema` las crea y sincroniza, incluidas las migraciones):

| Colección | Campos | Índices |
| --- | --- | --- |
| `flexicms_ai_conversations` | `id` (text), `assistant`, `surface`, `userId`, `title`, `context` (JSON), `lastMessageAt`, `createdAt`, `updatedAt` | `(userId, updatedAt)` |
| `flexicms_ai_messages` | `id`, `conversationId`, `seq`, `role`, `parts` (JSON) | `(conversationId, seq)` único |

- Ambas llevan `admin.hidden: true` y access `false`; el plugin accede vía adapter interno.
- Esa misma llamada registra los endpoints de historial y el task de retención `flexicms_ai_history_cleanup` (cron diario `0 3 * * *`, cola `default`). El slug del task y las colecciones están reservados: si ya existen, el plugin lanza error `[flexicms:plugin-ai]`.

## Persistencia por turno

- `createChatHandler` persiste al terminar el stream (`onEnd`) los mensajes nuevos del cliente + la respuesta del asistente (`UIMessage` con sus partes).
- Nunca se persiste un turno cancelado/abortado como completado (`isAborted`/`isCancelled`).
- No se guarda reasoning interno ni metadata de proveedor; se eliminan `callProviderMetadata`, `resultProviderMetadata` y firmas de aprobación.
- Resultados de tool y errores se truncan (8.000 caracteres) y se redactan secretos (`sk-...`, `Bearer ...`, claves `apiKey`/`secret`/`token`).
- `context` guarda referencias (`collection`, `docId`, `global`, `locale`, `url`), no copias de documentos.
- El título es el primer texto del usuario (máx. 80 caracteres) si la conversación aún no tiene título.
- Si el cliente no envía `id`, el servidor genera uno y lo devuelve en `X-FlexiCMS-AI-Conversation-Id`. `createFlexiChat` genera un UUID por defecto y envía ese `id`.

## Endpoints (`visibility: 'own'`)

Con `history.enabled` en el asistente se registran (con `Cache-Control: no-store`):

- `GET /api/admin/ai/conversations` (o `/api/ai/conversations` en site): lista conversaciones propias con `assistant`/`surface`/`context`/`title`/fechas.
- `GET /api/admin/ai/conversations/:id`: devuelve `{ conversation, messages: UIMessage[] }` de una conversación propia.
- `DELETE /api/admin/ai/conversations/:id`: borra conversación y mensajes propios (comprueba `Origin`/CSRF).
- Sin sesión admin: `401`. Si la conversación no existe o pertenece a otro usuario: `404` (no se filtra su existencia).

## Reanudar sin re-ejecutar tools

- El endpoint de chat con `id` carga el historial persistido del usuario y lo antepone a los mensajes nuevos del cliente; la fuente de verdad es el servidor. Un `id` ajeno responde `404`.
- Reabrir una conversación es solo lectura: la UI hidrata `Chat` con los `UIMessage[]` persistidos y no re-ejecuta tools ni aprobaciones; la idempotencia se apoya en `toolCallId` y en el estado de cada tool.
- Los permisos actuales siguen mandando al ejecutar tools nuevas (las tools usan siempre el usuario de la sesión).

## Retención y borrado

- El task `flexicms_ai_history_cleanup` elimina conversaciones con `updatedAt` anterior a `now - retentionDays` por `assistant` y sus mensajes. Se encola/dispara con el runner de `jobs-queue` (CLI, endpoint, `autoRun` o Local API), como cualquier schedule.
- Al eliminar el usuario admin (hook `afterDelete` de la colección `admin.user`) se borran todas sus conversaciones y mensajes.
- Si el usuario se elimina por un proceso externo que no dispara hooks, sus conversaciones quedan inaccesibles (su sesión ya no existe) y la retención las limpia; `deleteAiHistoryForUser(db, { userId })` está disponible para limpieza manual.
