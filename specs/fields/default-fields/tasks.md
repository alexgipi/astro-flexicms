# Tasks Default Fields — FlexiCMS

Checklist de ejecución. Ver `plan.md` para el enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-09-27
- **Estado:** parcial (id/createdAt/updatedAt ✅; auth/upload vía `resolveAuthFields`; trash/drafts ❌ por features pendientes).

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

## Fase 4 — trash / drafts (features pendientes)

- [ ] `deletedAt` con soft-delete
- [ ] `_status` con drafts

## Fase 5 — Verificación

- [ ] Toda colección tiene `id`/`createdAt`/`updatedAt` en la API y en BD
- [ ] Override de `apiKey` mergea (access/hooks preservados)
- [x] Declarar `salt` en la raíz falla al arrancar (`pnpm test:fields:option2`)
- [x] Declarar `storageKey` dentro de un `group` es válido
