# Plan Default Fields — FlexiCMS

Análisis de la implementación actual frente al contrato (`spec.md`) y enfoque para completar las brechas.

- **Última actualización:** 2026-12-12
- **Estado:** `id`/timestamps, auth/upload, `_status` con Drafts y `deletedAt` (inyectado por `../../trash/`) implementados; custom ID es decisión futura.

## Estado actual (implementado)

- `id` (UUID string) + `createdAt`/`updatedAt` generados en la creación/escritura de colecciones.
- `_status` se inyecta solo con `versions.drafts` en colecciones y globals; ver `src/lib/versions/status.ts` y `specs/versions/spec.md` V4.
- `resolveAuthFields` (`src/lib/auth/fields`) inyecta campos auth (email/password/…) con merge de overrides (usado por `injectSlugFields`).
- Campos base de upload generados y protegidos (`filename`, `mimeType`, `filesize`, `width`, `height`, `url`, `sizes`, `focalX/Y`, `thumbnailURL`, `storageKey`, `storageAdapter`, `prefix`) — ver `../../upload/spec.md`.
- Campos `image`/`date` antiguos se renombran (common Fase 0).
- `validateConfig` (`validateTopLevelFieldNames` en `src/lib/flexi/config-helpers.ts`) rechaza los nombres reservados en la raíz efectiva y valida el tipo de los overrides de `id`/`createdAt`/`updatedAt`.

## Brechas frente al contrato

| # | Brecha | Requisito | Impacto |
| --- | --- | --- | --- |
| G1 | `deletedAt`/`trash` | R1 | ✅ Inyectado por `../../trash/` en `collectionSchemaFields`/`ensureSchema` (`packages/core/src/collections.ts`); no declarable por el usuario (trash R1.3). Evidencia: `../../trash/tasks.md` y `test/core/integration/trash.int.spec.ts` |
| G2 | `_status`/drafts/versionado | R1 | ✅ `_status` generado por `src/lib/versions/status.ts`; `deletedAt` cubierto por `../../trash/` |
| G4 | Custom ID (`number`/`text`) sin soporte | R1.1 | decisión futura |

## Decisiones de diseño

- **Reservados solo en la raíz**: un `name` reservado dentro de `group`/`array`/`blocks` es una clave de subdocumento y no colisiona con el campo interno. Reclamarlo en cualquier profundidad habría pedido al desarrollador que renombrara claves de sus propios datos.
- **Los layouts se promocionan**: en cambio, los hijos de `row`/`collapsible`/`tabs` sin `name` **sí** son claves del documento, así que se validan como raíz. La comprobación se hace sobre el árbol aplanado, no sobre `fields` en crudo.
- **Comprobación separada del resto de validaciones de campo**: `validateFieldConfig` recorre el árbol entero para tipos y opciones; la regla de nombre necesita ver el árbol *aplanado*. Separarlas evita duplicar el aplanado y deja el error con el prefijo del campo concreto (`posts.storageKey`).
- **Tipado de los overrides**: `createdAt` como `text` compila pero rompería el contrato de la API en silencio; se rechaza en `validateConfig` con un mensaje que nombra el tipo esperado.
- **`_verificationToken` no reservado**: los campos de `verify` son auth (se mergean por diseño, como `apiKey`); solo `salt`/`hash` son internos de la biblioteca de contraseñas. Reservarlo impediría el override documentado de esos campos.

## Orden sugerido

1. G5 (fail fast de reservados) — barato y previene configs rotas. ✅
2. `_status` sigue a `../../versions/` (implementado); `deletedAt` lo inyecta `../../trash/` (implementado).
3. Custom ID cuando se defina el contrato de PK.

## Riesgos

- Renombrar tipos de los generados (boolean→checkbox, datetime→date) debe respetar los campos ya persistidos.
- Al aplanar layouts para validar nombres, un campo repetido en dos ramas del layout se detectaría solo por el chequeo de duplicados de `validateConfig`, no por el de reservados.
