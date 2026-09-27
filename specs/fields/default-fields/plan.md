# Plan Default Fields — FlexiCMS

Análisis de la implementación actual frente al contrato (`spec.md`) y enfoque para completar las brechas.

- **Última actualización:** 2026-09-27
- **Estado:** parcial (⚠️): `id`/`createdAt`/`updatedAt` ✅; auth/upload ✅; trash/drafts ❌ por features pendientes; custom ID ❌ decisión futura.

## Estado actual (implementado)

- `id` (UUID string) + `createdAt`/`updatedAt` generados en la creación/escritura de colecciones.
- `resolveAuthFields` (`src/lib/auth/fields`) inyecta campos auth (email/password/…) con merge de overrides (usado por `injectSlugFields`).
- Campos base de upload generados y protegidos (`filename`, `mimeType`, `filesize`, `width`, `height`, `url`, `sizes`, `focalX/Y`, `thumbnailURL`, `storageKey`, `storageAdapter`, `prefix`) — ver `../../upload/spec.md`.
- Campos `image`/`date` antiguos se renombran (common Fase 0).
- `validateConfig` (`validateTopLevelFieldNames` en `src/lib/flexi/config-helpers.ts`) rechaza los nombres reservados en la raíz efectiva y valida el tipo de los overrides de `id`/`createdAt`/`updatedAt`.

## Brechas frente al contrato

| # | Brecha | Requisito | Impacto |
| --- | --- | --- | --- |
| G1 | Sin `deletedAt`/`trash` | R1 | ✗ feature trash pendiente |
| G2 | Sin `_status`/drafts/versionado | R1 | ✗ feature drafts pendiente |
| G4 | Custom ID (`number`/`text`) sin soporte | R1.1 | decisión futura |

## Decisiones de diseño

- **Reservados solo en la raíz**: un `name` reservado dentro de `group`/`array`/`blocks` es una clave de subdocumento y no colisiona con el campo interno. Reclamarlo en cualquier profundidad habría pedido al desarrollador que renombrara claves de sus propios datos.
- **Los layouts se promocionan**: en cambio, los hijos de `row`/`collapsible`/`tabs` sin `name` **sí** son claves del documento, así que se validan como raíz. La comprobación se hace sobre el árbol aplanado, no sobre `fields` en crudo.
- **Comprobación separada del resto de validaciones de campo**: `validateFieldConfig` recorre el árbol entero para tipos y opciones; la regla de nombre necesita ver el árbol *aplanado*. Separarlas evita duplicar el aplanado y deja el error con el prefijo del campo concreto (`posts.storageKey`).
- **Tipado de los overrides**: `createdAt` como `text` compila pero rompería el contrato de la API en silencio; se rechaza en `validateConfig` con un mensaje que nombra el tipo esperado.
- **`_verificationToken` no reservado**: los campos de `verify` son auth (se mergean por diseño, como `apiKey`); solo `salt`/`hash` son internos de la biblioteca de contraseñas. Reservarlo impediría el override documentado de esos campos.

## Orden sugerido

1. G5 (fail fast de reservados) — barato y previene configs rotas. ✅
2. trash/drafts cuando sus features existan.
3. Custom ID cuando se defina el contrato de PK.

## Riesgos

- Renombrar tipos de los generados (boolean→checkbox, datetime→date) debe respetar los campos ya persistidos.
- Al aplanar layouts para validar nombres, un campo repetido en dos ramas del layout se detectaría solo por el chequeo de duplicados de `validateConfig`, no por el de reservados.
