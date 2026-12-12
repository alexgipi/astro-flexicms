# Plan Default Fields — FlexiCMS

Análisis de la implementación actual frente al contrato (`spec.md`) y enfoque para completar las brechas.

- **Última actualización:** 2026-12-12
- **Estado:** overrides de `id` (custom `text`/`number`), `createdAt`, `updatedAt` y `deletedAt`, auth/upload y `_status` con Drafts implementados; queda la migración manual de tipo de `id` en tablas ya existentes.

## Estado actual (implementado)

- `id` (UUID string por defecto; custom `text`/`number` con `required` o hook `beforeChange`) + `createdAt`/`updatedAt`/`deletedAt` generados en la creación/escritura de colecciones.
- `packages/core/src/custom-id.ts` detecta/normaliza el ID custom; `createTable` (Postgres) deduce el tipo de columna del override y hace dedupe de campos generados; Mongo adapta el validator y no genera UUID para colecciones con ID custom.
- `_status` se inyecta solo con `versions.drafts` en colecciones y globals; ver `src/lib/versions/status.ts` y `specs/versions/spec.md` V4.
- `resolveAuthFields` (`src/lib/auth/fields`) inyecta campos auth (email/password/…) con merge de overrides (usado por `injectSlugFields`).
- Campos base de upload generados y protegidos (`filename`, `mimeType`, `filesize`, `width`, `height`, `url`, `sizes`, `focalX/Y`, `thumbnailURL`, `storageKey`, `storageAdapter`, `prefix`) — ver `../../upload/spec.md`.
- Campos `image`/`date` antiguos se renombran (common Fase 0).
- `validateConfig` (`validateTopLevelFieldNames` en `src/lib/flexi/config-helpers.ts`) rechaza los nombres reservados en la raíz efectiva y valida el tipo de los overrides de `id`/`createdAt`/`updatedAt`.

## Brechas frente al contrato

| # | Brecha | Requisito | Impacto |
| --- | --- | --- | --- |
| G1 | `deletedAt`/`trash` | R1 | ✅ Inyectado con `trash` o sustituido por un override `date` sin duplicar columna (`collectionSchemaFields`/`ensureSchema`); valor gestionado por `delete`/`restore` (trash R5.4). Evidencia: `../../trash/tasks.md`, `test/core/integration/trash.int.spec.ts`, `test/core/integration/default-fields-custom-id.int.spec.ts` |
| G2 | `_status`/drafts/versionado | R1 | ✅ `_status` generado por `src/lib/versions/status.ts`; `deletedAt` cubierto por `../../trash/` y su override |
| G4 | Custom ID (`number`/`text`) sin soporte | R1.1 | ✅ Resuelto: semántica Payload (`required` o hook `beforeChange`), columna `BIGINT`/`TEXT` en Postgres, validator numérico en Mongo, normalización en Admin/REST, referencias `string \| number` y tipos generados. Evidencia: `test/core/integration/default-fields-custom-id.int.spec.ts` |

## Decisiones de diseño

- **Reservados solo en la raíz**: un `name` reservado dentro de `group`/`array`/`blocks` es una clave de subdocumento y no colisiona con el campo interno. Reclamarlo en cualquier profundidad habría pedido al desarrollador que renombrara claves de sus propios datos.
- **Los layouts se promocionan**: en cambio, los hijos de `row`/`collapsible`/`tabs` sin `name` **sí** son claves del documento, así que se validan como raíz. La comprobación se hace sobre el árbol aplanado, no sobre `fields` en crudo.
- **Comprobación separada del resto de validaciones de campo**: `validateFieldConfig` recorre el árbol entero para tipos y opciones; la regla de nombre necesita ver el árbol *aplanado*. Separarlas evita duplicar el aplanado y deja el error con el prefijo del campo concreto (`posts.storageKey`).
- **Tipado de los overrides**: `createdAt` como `text` compila pero rompería el contrato de la API en silencio; se rechaza en `validateConfig` con un mensaje que nombra el tipo esperado.
- **`_verificationToken` no reservado**: los campos de `verify` son auth (se mergean por diseño, como `apiKey`); solo `salt`/`hash` son internos de la biblioteca de contraseñas. Reservarlo impediría el override documentado de esos campos.
- **Custom ID sin autoincrement**: se exige `required` o hook `beforeChange` como en la doc de Payload; `idType: 'serial'` sigue siendo una opción del adapter Postgres, no una consecuencia del override. En Mongo el ID numérico usa el soporte existente de `useBigIntForNumberIDs`.
- **Dedupe de generados**: `createTable` omite `id`/`createdAt`/`updatedAt` si el usuario los declara; el override de timestamps antes solo se validaba en config y duplicaba columnas.
- **`deletedAt` config-only**: se permite declararlo como `date` con `trash: true` (merge en `collectionSchemaFields`), pero `buildRecord`/`buildPatch` lo excluyen: trashear/restaurar siguen siendo operaciones con access propio (trash R5.4).

## Orden sugerido

1. G5 (fail fast de reservados) — barato y previene configs rotas. ✅
2. `_status` sigue a `../../versions/`; `deletedAt` cubierto por `../../trash/` y su override. ✅
3. Custom ID y dedupe de columnas generadas. ✅
4. Migración manual del tipo de `id` en tablas existentes (fuera de alcance del push automático).

## Riesgos

- Renombrar tipos de los generados (boolean→checkbox, datetime→date) debe respetar los campos ya persistidos.
- Al aplanar layouts para validar nombres, un campo repetido en dos ramas del layout se detectaría solo por el chequeo de duplicados de `validateConfig`, no por el de reservados.
