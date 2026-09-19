# Tasks Default Fields — FlexiCMS

Checklist de ejecución. Ver `plan.md` para el enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-09-18
- **Estado:** parcial (id/createdAt/updatedAt ✅; auth parcial).

## Fase 1 — Protección de config (G5)

- [ ] `validateConfig` rechaza campos internos reservados no soportados
- [ ] Overrides `id`/`createdAt`/`updatedAt` permitidos solo con tipos correctos (`date` para timestamps)

## Fase 2 — Campos auth

- [ ] Revisar `resolveAuthFields` contra el contrato (email/password/username/apiKey/verify/sessions)
- [ ] Documentar merge de overrides + reservados (`salt`, `hash`)

## Fase 3 — Campos upload (con `../upload/`)

- [ ] `filename`, `mimeType`, `filesize`, `width`, `height`, `url`, `thumbnailURL` generados al habilitar upload
- [ ] `focalX/focalY`, `sizes` según config

## Fase 4 — trash / drafts (features pendientes)

- [ ] `deletedAt` con soft-delete
- [ ] `_status` con drafts

## Fase 5 — Verificación

- [ ] Toda colección tiene `id`/`createdAt`/`updatedAt` en la API y en BD
- [ ] Override de `apiKey` mergea (access/hooks preservados)
- [ ] Declarar `salt` en la config falla en arranque