# Spec Default Fields — FlexiCMS

- **Referencia:** `docs/fields/default-fields.md` (Payload)
- **Ámbito:** campos que flexicms **genera automáticamente** en colecciones/globals según su configuración (`id`, timestamps, auth, upload, drafts), y su política de override.
- **Última actualización:** 2026-09-18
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
| `deletedAt` | Colecciones con `trash` | Sustituye al generado. | ❌ (no hay trash/soft-delete). |
| `_status` | Colecciones/globals con drafts | Merge (mantener `select` de drafts). | ❌ (no hay versionado/drafts). |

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

- `salt` y `hash` son reservados (no override) — parity Payload.

### R3 — Campos de upload

Se añaden con la colección upload (cuando esta exista — ver `../upload/`):

| Campos | Cuando |
| --- | --- |
| `filename`, `mimeType`, `filesize`, `width`, `height`, `url`, `thumbnailURL` | Uploads habilitados. |
| `focalX`, `focalY` | Focal points o `imageSizes`/`resizeOptions`. |
| `sizes` | `imageSizes` configurados. |

- `file` es reservado (no override).

### R4 — Política de override

1. Un campo top-level con el mismo `name` **sustituye** al generado para `id`/`createdAt`/`updatedAt` (campos de documento).
2. Para auth/upload, el campo definido **se deep-mergea** con el default (se preservan hooks y admin del default).
3. Otros campos internos (reservados) no deben declararse en `fields`.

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

## Criterios de aceptación (Definition of Done)

- [x] `id`/`createdAt`/`updatedAt` generados y documentados.
- [x] `resolveAuthFields` documentado como generador de campos auth con merge.
- [ ] `deletedAt` (trash), `_status` (drafts) y campos upload documentados como pendientes de sus features.
- [ ] Campos reservados protegidos (rechazar en config si se declaran).

## Desviaciones del contrato

- `id` es UUID string (Payload permite number/text custom; decisión FlexiCMS).
- Los campos de trash (`deletedAt`), drafts (`_status`) y upload dependen de features no implementadas; se marcan pendientes.