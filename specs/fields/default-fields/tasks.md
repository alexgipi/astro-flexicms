# Tasks Default Fields — FlexiCMS

Checklist de ejecución. Ver `plan.md` para el enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-12-12
- **Estado:** overrides de `id` (custom `text`/`number`), `createdAt`, `updatedAt` y `deletedAt`, auth/upload y `_status` con Drafts implementados; queda la migración manual de tipo de `id` en tablas ya existentes.

## Fase 1 — Protección de config (G5)

- [x] `validateConfig` rechaza campos internos reservados no soportados (`salt`, `hash`, `file`, `storageKey`, `storageAdapter`)
- [x] La comprobación es solo de raíz efectiva (incluye los campos promovidos por `row`/`collapsible`/`tabs`, excluye `group`/`array`/`blocks`)
- [x] Overrides `id`/`createdAt`/`updatedAt` permitidos solo con tipos correctos (`text`/`number` para `id`, `date` para timestamps)
- [x] ID custom exige `required` o hook `beforeChange`; `deletedAt` solo se declara como `date` con `trash: true` (`config-helpers.ts`, `test/core/unit/fields-option2.unit.spec.ts`)
- [x] `_verificationToken` no se reserva (se mergea con el default, como `apiKey`)

## Fase 2 — Campos auth

- [x] Revisar `resolveAuthFields` contra el contrato (email/password/username/apiKey/verify/sessions)
- [x] Documentar merge de overrides + reservados (`salt`, `hash`)

## Fase 3 — Campos upload (con `../upload/`)

- [x] `filename`, `mimeType`, `filesize`, `width`, `height`, `url`, `thumbnailURL` generados al habilitar upload
- [x] `focalX/focalY`, `sizes` según config

## Fase 4 — trash / drafts

- [x] `deletedAt` con soft-delete — implementado por `../../trash/` (`ensureSchema`/`collectionSchemaFields` en `packages/core/src/collections.ts`, `softDelete` en `packages/core/src/local-api/operations.ts`); evidencia `../../trash/tasks.md` y `test/core/integration/trash.int.spec.ts`
- [x] Override de `deletedAt` (`date`) sin duplicar columna y valor no escribible desde el body (`casting.ts#buildPatch`); evidencia `test/core/integration/default-fields-custom-id.int.spec.ts`
- [x] `_status` con Drafts, conforme a `../../versions/spec.md` V4 (`src/lib/versions/status.ts`).

## Fase 4b — Custom ID (R1.1/R4.2)

- [x] Detección/normalización del ID custom (`packages/core/src/custom-id.ts`) y validación de valor (texto sin `/`/`.`, número entero; decimales no se normalizan)
- [x] Respeto de `data.id` en create sin generar UUID; hook `beforeChange` puede generar el ID
- [x] Columna `BIGINT`/`TEXT` en Postgres y validator numérico en Mongo; adapters no autogeneran UUID en colecciones con ID custom
- [x] Referencias/filterOptions con IDs `string | number`, normalización en Admin/REST y tipos generados por colección
- [x] Dedupe de columnas generadas en `createTable` (`id`/`createdAt`/`updatedAt`)
- [x] `duplicate` con ID custom: hook `beforeDuplicate` aporta el ID (400 sin él, 409 si colisiona); los tipos generados no repiten `id` en `required`

## Fase 5 — Verificación

- [ ] Toda colección tiene `id`/`createdAt`/`updatedAt` en la API y en BD
- [ ] Override de `apiKey` mergea (access/hooks preservados)
- [x] Declarar `salt` en la raíz falla al arrancar (`pnpm test:fields:option2`)
- [x] Declarar `storageKey` dentro de un `group` es válido
- [x] `test/core/integration/default-fields-custom-id.int.spec.ts`: ID custom text/number/hook, trash override y dedupe de timestamps
- [ ] Migración manual del tipo de `id` en tablas ya existentes (no incluida en el push automático)
