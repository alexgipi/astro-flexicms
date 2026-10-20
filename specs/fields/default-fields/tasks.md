# Tasks Default Fields — FlexiCMS

Checklist de ejecución. Ver `plan.md` para el enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-10-14
- **Estado:** parcial: `id`/timestamps, auth/upload y `_status` con Drafts implementados; `deletedAt`/trash pendiente; custom ID es decisión futura.

## Fase 1 — Protección de config (G5)

- [x] `validateConfig` rechaza campos internos reservados no soportados (`salt`, `hash`, `file`, `storageKey`, `storageAdapter`)
- [x] La comprobación es solo de raíz efectiva (incluye los campos promovidos por `row`/`collapsible`/`tabs`, excluye `group`/`array`/`blocks`)
- [x] Overrides `id`/`createdAt`/`updatedAt` permitidos solo con tipos correctos (`text` para `id`, `date` para timestamps)
- [x] `_verificationToken` no se reserva (se mergea con el default, como `apiKey`)

## Fase 2 — Campos auth

- [x] Revisar `resolveAuthFields` contra el contrato (email/password/username/apiKey/verify/sessions)
- [x] Documentar merge de overrides + reservados (`salt`, `hash`)

## Fase 3 — Campos upload (con `../upload/`)

- [x] `filename`, `mimeType`, `filesize`, `width`, `height`, `url`, `thumbnailURL` generados al habilitar upload
- [x] `focalX/focalY`, `sizes` según config

## Fase 4 — trash / drafts

- [ ] `deletedAt` con soft-delete
- [x] `_status` con Drafts, conforme a `../../versions/spec.md` V4 (`src/lib/versions/status.ts`).

## Fase 5 — Verificación

- [ ] Toda colección tiene `id`/`createdAt`/`updatedAt` en la API y en BD
- [ ] Override de `apiKey` mergea (access/hooks preservados)
- [x] Declarar `salt` en la raíz falla al arrancar (`pnpm test:fields:option2`)
- [x] Declarar `storageKey` dentro de un `group` es válido
