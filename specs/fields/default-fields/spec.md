# Spec Default Fields — FlexiCMS

- **Referencia:** `docs/fields/default-fields.md` (Payload)
- **Ámbito:** campos que flexicms **genera automáticamente** en colecciones/globals según su configuración (`id`, timestamps, auth, upload, drafts), y su política de override.
- **Última actualización:** 2026-12-12
- **Prerrequisitos:** `specs/fields/common/spec.md`.

## Contexto

Payload inyecta campos por config. FlexiCMS ya genera `id` (UUID string), `createdAt` y `updatedAt`; la capa de auth genera `email`/`password`/etc. (`resolveAuthFields`). Esta spec fija el contrato de campos generados y su override.

## Requisitos

### R1 — Campos de documento

| Campo | Añadido cuando | Override | Implementado FlexiCMS |
| --- | --- | --- | --- |
| `id` | Todas las colecciones | Sustituye al generado (custom ID). | ✅ (UUID string; custom ID no soportado aún). |
| `createdAt` | Colecciones con timestamps y globals | Sustituye al generado (mantener `date`). | ✅ |
| `updatedAt` | Ídem | Ídem. | ✅ |
| `deletedAt` | Colecciones con `trash` | No declarable: lo inyecta `../../trash/` (R1.3). | ✅ `packages/core/src/collections.ts` (`collectionSchemaFields`/`ensureSchema`); contrato en `../../trash/spec.md` R1. |
| `_status` | Colecciones/globals con drafts | Merge (mantener `select` de drafts). | ✅ `src/lib/versions/status.ts`; contrato en `../../versions/spec.md` V4. |

- **R1.1** `id`: string UUID (convención FlexiCMS). Custom ID (`number`/`text` sin `/` ni `.`) es decisión futura.
- **R1.2** `createdAt`/`updatedAt` se suman automáticamente en la creación/actualización (ya en `collections.ts`/rutas API).

### R2 — Campos de auth

Se añaden según la config de auth; override por merge (`resolveAuthFields`):

| Campos | Cuando |
| --- | --- |
| `email`, `password`, `resetPasswordToken`, `resetPasswordExpiration` | Estrategia local. |
| `username` | Toda colección con `auth` (desviación de Payload; ver `specs/authentication/username`). |
| `enableAPIKey`, `apiKey`, `apiKeyIndex` | `useAPIKey`. |
| `_verified`, `_verificationToken` | `verify`. |
| `loginAttempts`, `lockUntil` | `maxLoginAttempts > 0`. |
| `sessions` | `useSessions`. |

- `salt` y `hash` son reservados (no override) — parity Payload. `_verificationToken` **no** es reservado: es un campo auth más y se_override por merge como cualquier otro (ver R4.4).

### R3 — Campos de upload

Se añaden con `upload: true | UploadConfig` (ver `../../upload/spec.md` y `../upload/spec.md`):

| Campos | Cuando | Exposición |
| --- | --- | --- |
| `filename`, `mimeType`, `filesize` | Uploads habilitados y hay binario. | Metadata del documento. |
| `width`, `height` | El binario es una imagen reconocida. | Metadata del documento. |
| `url` | El documento representa un archivo persistido. | Derivada de la ruta segura o del adapter; no identifica el objeto. |
| `sizes` | `imageSizes` configurados. | Metadata por variante. |
| `focalX`, `focalY` | Cuando focal point está habilitado. | Metadata de imagen. |
| `thumbnailURL` | Cuando la config de Admin pide thumbnail. | Derivada para Admin, no es key de storage. |
| `storageKey` | Todo objeto/variante persistido. | Interna, oculta y nunca editable por `data`. |
| `storageAdapter` | Todo objeto/variante persistido. | Identificador interno del adapter usado; no es editable ni visible en API/Admin. |
| `prefix` | Si prefixes están habilitados para la colección. | Prefix lógico por documento; se normaliza y no es ruta física. |

- `file`, `storageKey` y `storageAdapter` son nombres reservados (no override); `url`/`thumbnailURL` son valores derivados, no keys físicas de storage.
- En colecciones upload, `filename` se inicializa desde el archivo y solo se puede cambiar mediante el flujo de rename de `../../upload/filename-urls/spec.md`; renombrarlo no altera la identidad del objeto físico.

### R4 — Política de override

1. Un campo top-level con el mismo `name` **sustituye** al generado para `id`/`createdAt`/`updatedAt` (campos de documento).
2. Para auth/upload, el campo definido **se deep-mergea** con el default (se preservan hooks y admin del default).
3. Otros campos internos (reservados) no deben declararse en `fields`.

#### R4.1 — Nombres reservados

Lista vigente: `salt`, `hash`, `file`, `storageKey`, `storageAdapter`.

- `validateConfig` rechaza un campo top-level cuyo `name` esté en la lista: error `'<collection>.<name>: es un nombre de campo interno reservado'`.
- **Solo se comprueba la raíz efectiva del documento.** Un `name` reservado dentro de `group`/`array`/`blocks` es una clave normal del subdocumento y **no** colisiona con nada.
- Sí se comprueban los campos **promovidos a raíz** por un layout (`row`, `collapsible`, `tabs` sin `name`), porque acaban siendo claves del documento.
- `_verificationToken` (y el resto de campos auth) quedan fuera de la lista: se hace merge con el default, igual que `apiKey`.

#### R4.2 — Tipos de los overrides de documento

- `id` → debe declararse como `text`.
- `createdAt`/`updatedAt` → deben declararse como `date`.

Cualquier otro tipo es un error de config explícito, para no romper el contrato de la API.

### R5 — Comportamiento common aplicado

- Los campos generados se tratan como del esquema de la colección (casting, proyectos, validación, access).
- `id` no editable desde el Admin; `createdAt`/`updatedAt` readOnly.
- No se exponen los campos reservados en la API salvo los documentados aquí.

## Ejemplos

### Override de apiKey en una colección auth

```ts
{
	name: 'apiKey',
	type: 'text',
	access: { read: ({ req }) => Boolean(req.flexicms.user) },
}
```

### Override de timestamps con layout

```ts
{
	type: 'collapsible',
	label: 'Auditoría',
	fields: [
		{ name: 'createdAt', type: 'date', admin: { date: { pickerAppearance: 'dayAndTime' } } },
		{ name: 'updatedAt', type: 'date' },
	],
}
```

### Inválido: reservado y tipo incorrecto

```ts
{ name: 'storageKey', type: 'text' }   // ❌ reservado en la raíz
{ name: 'createdAt', type: 'text' }    // ❌ debe ser 'date'
{ name: 'meta', type: 'group', fields: [{ name: 'storageKey', type: 'text' }] } // ✅ clave normal del subdocumento
```

## Criterios de aceptación (Definition of Done)

- [x] `id`/`createdAt`/`updatedAt` generados y documentados.
- [x] `resolveAuthFields` documentado como generador de campos auth con merge.
- [x] `_status` (drafts) se genera solo con `versions.drafts` conforme a `../../versions/spec.md` V4; `deletedAt` lo inyecta `../../trash/` en el esquema de colecciones con `trash` (`collectionSchemaFields`/`ensureSchema`), con soft delete y restore en la Local API. Evidencia: `../../trash/tasks.md` y `test/core/integration/trash.int.spec.ts`.
- [x] Campos base administrados de upload generados para colecciones `upload`, con claves internas protegidas; `filename` editable solo mediante el flujo de rename.
- [x] Generación de dimensiones de imagen y metadata de variantes cuando `imageSizes` está configurado; las keys internas de las variantes no se exponen.
- [x] Campos reservados protegidos: `validateConfig` los rechaza en la raíz efectiva, con override de tipos de `id`/`createdAt`/`updatedAt`.

## Desviaciones del contrato

- `id` es UUID string (Payload permite number/text custom; decisión FlexiCMS).
- El campo de trash (`deletedAt`) lo inyecta `../../trash/` (R1.3: no declarable en `fields`, no editable desde el body), no es un override de esta spec. `_status` se implementa con Drafts y se especifica en `../../versions/spec.md`. Los campos base de upload e Image Sizes están implementados; el field referencial y otras extensiones de Admin siguen pendientes según `../../upload/spec.md`.
