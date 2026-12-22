# AI — Tools de servidor y catálogo `content_*`

## `defineTool`

```ts
import { z } from 'zod';
import { defineTool } from '@flexicms/ai/server';

const findPostBySlug = defineTool({
  name: 'find_post_by_slug',
  description: 'Busca un post por slug y devuelve su resumen.',
  input: z.object({ slug: z.string().min(1) }),
  scope: 'admin', // 'admin' | 'site'
  requiresApproval: false,
  execute: async ({ input, flexicms, user, req, toolCallId, abortSignal }) => {
    const result = await flexicms.find({
      collection: 'posts',
      where: { slug: { equals: input.slug } },
      limit: 1,
      overrideAccess: false, // respeta access/hooks/locks del usuario de sesión
      user,
      req,
    });
    return result;
  },
});
```

- `input` es un schema Zod que se convierte a JSON schema para el modelo.
- `execute` recibe `{ input, toolCallId, flexicms, user, req, abortSignal }`.
- `flexicms`/`req.flexicms` están ligados a la sesión. Usa siempre `overrideAccess: false` y `user`; las tools built-in de FlexiCMS nunca bypassan access.
- `scope` debe coincidir con el perfil (`admin` o `site`); la validación y `createChatHandler` rechazan mezclas.
- Los resultados se truncan a 8.000 caracteres (configurable en `createChatHandler`) y los errores desconocidos se sustituyen por `Tool execution failed`. Para devolver un error de negocio seguro usa `AiToolError`.

## `contentTools(options)`

Genera la única familia built-in de servidor, con allowlist explícita:

```ts
import { contentTools } from '@flexicms/ai/server';

const tools = contentTools({
  collections: ['posts', 'pages'],
  globals: ['site_settings'],
  operations: ['find', 'findByID', 'count', 'create', 'update', 'getGlobal', 'updateGlobal'],
});
```

- `delete` no existe en V1.
- `collections`, `globals` y `operations` son allowlists; los enums del schema del modelo solo contienen los slugs permitidos.
- `scope` opcional (`'admin'` por defecto): usa `scope: 'site'` si montas el catálogo en `assistants.site` (normalmente con operaciones de solo lectura).
- Cada tool opera con `overrideAccess: false`, el usuario de la sesión, `req` y la Local API, heredando access, field access, validación, hooks, locks y drafts/versions.

### Catálogo V1

| Tool | Argumentos | Tipo | Aprobación |
| --- | --- | --- | --- |
| `content_find` | `{ collection, where?, sort?, limit?, page?, depth?, locale?, draft? }` | Lectura | No |
| `content_findByID` | `{ collection, id, depth?, locale?, draft? }` | Lectura | No |
| `content_count` | `{ collection, where?, locale?, draft? }` | Lectura | No |
| `content_create` | `{ collection, data, locale?, draft? }` | Escritura | Sí |
| `content_update` | `{ collection, id, changes, locale?, draft? }` | Escritura | Sí |
| `content_getGlobal` | `{ global, depth?, locale?, draft? }` | Lectura | No |
| `content_updateGlobal` | `{ global, changes, locale?, draft? }` | Escritura | Sí |

Restricciones de argumentos:

- `limit`: 1–20 (default 10). `depth`: 0–2 (default 2). `page`: entero >= 1.
- `draft: true` solo se permite si la colección/global tiene drafts habilitados.
- `locale` se delega a la Local API (valida locales configurados).
- `where`: solo campos de datos de la allowlist del owner y operadores permitidos (`equals`, `not_equals`, `greater_than`, `greater_than_equal`, `less_than`, `less_than_equal`, `like`, `contains`, `in`, `not_in`, `all`, `exists`, `near`, `within`, `intersects`, `and`, `or`). Se rechazan campos de sistema (`id`, `createdAt`, `updatedAt`, `deletedAt`, `_status`) y `join`/`ui`.
- `sort`: campos de datos permitidos + `createdAt`/`updatedAt`; admite `-campo` (descendente), `campo`/`+campo` (ascendente) o `campo asc|desc` (p. ej. `-createdAt`, `createdAt desc`, o array de claves) y hasta 5 claves. El error de campo inválido indica la sintaxis esperada.
- `data` de `content_create`: objeto completo; se rechazan claves desconocidas, campos de sistema, `join`/`ui` y subcampos desconocidos en grupos. La Local API aplica además validación y hooks.
- `changes` máx. 50 (ver abajo).

### `changes: [{ path, value }]`

`content_update` y `content_updateGlobal` reciben una lista no vacía (máx. 50) de cambios parciales:

```json
{
  "collection": "posts",
  "id": "abc",
  "changes": [
    { "path": "title", "value": "Nuevo título" },
    { "path": "seo.title", "value": "SEO" },
    { "path": "gallery", "value": [{ "url": "/a.jpg" }] },
    { "path": "featured", "value": null }
  ]
}
```

Semántica:

- `path` es punteado sobre campos efectivos. Los layouts transparentes (`row`, `collapsible`, `tabs` sin nombre, `group` sin nombre) no aparecen en el path; un `group` o tab con nombre sí (`seo.title`).
- Se rechazan paths desconocidos, vacíos, con índices numéricos (`gallery.0.url` no está permitido en tools de servidor), campos de sistema y `join`/`ui`. Tampoco se puede descender dentro de `array`/`blocks`/`richText`.
- Un path dentro de un `group` con nombre **fusiona** con el grupo actual conservando hermanos no mencionados.
- `array`, `blocks` y `richText` se reemplazan completos cuando el path apunta al campo contenedor.
- `null` limpia el campo; omitir un path no lo toca.
- La tool lee el documento actual con `findByID`/`findGlobal` (`overrideAccess: false`, mismo `user`, `locale`, `draft`), construye un patch de los campos top-level afectados y llama a `update`/`updateGlobal` con `overrideAccess: false`. Si no hay permiso de lectura/actualización o el path es inválido, devuelve error de tool sin escribir.
- La Local API no acepta paths en `update`: este merge vive en la capa de tools.

## Aprobaciones

Las escrituras (`content_create`, `content_update`, `content_updateGlobal`) se marcan con `requiresApproval: true`, lo que activa `toolApproval: 'user-approval'` en el AI SDK. El modelo emite una petición de aprobación y la UI muestra Aprobar/Denegar; la aprobación se firma en servidor con `experimental_toolApprovalSecret` derivado de `config.secret`. Un cliente no puede fabricar aprobaciones ni saltarse la pausa. Denegar devuelve `output-denied` sin ejecutar efectos.

## Truncado y redacción

- Resultados de tools se truncan antes de volver al modelo (8.000 caracteres por defecto).
- Errores de tool desconocidos se enmascaran; `AiToolError` conserva un mensaje seguro que además se sanea (sin stack, rutas, credenciales).
- En el historial los outputs/errores se truncan y redactan secretos (`sk-...`, `Bearer ...`, claves `apiKey`/`secret`/`token`).
