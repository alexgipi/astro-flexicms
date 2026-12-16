# Plan Local API — FlexiCMS

Análisis de la implementación actual frente al contrato (`spec.md`) y enfoque para completar las brechas.

- **Última actualización:** 2026-12-16
- **Estado:** CRUD, `joins`, uploads, `duplicate`/`duplicateFromID`, `findDistinct`, Versions/Drafts/Autosave, `locale`/`fallbackLocale` (L12), `overrideLock` (L13), `permissions` en `auth` (L23, 2026-12-16) y generación de tipos (L36) implementados. Único pendiente: la parity HTTP específica de Versions (verificación). Versions se prueba en `test/core/integration/versions-api-test.int.spec.ts` y `test/core/integration/versions-drafts-test.int.spec.ts`; permisos en `test/core/unit/auth-permissions.unit.spec.ts`, `test/core/integration/auth-permissions.int.spec.ts` y `test/astro/integration/access-operation.int.spec.ts` (`pnpm test:permissions`, 14/14).

> **Corrección (2026-12-13):** los globals usan la identidad de Payload: tabla/colección por global con `id` normal generado por el adapter y un campo `globalType` (el slug) que identifica el singleton. Antes el `id` era el propio slug, lo que bajo `postgresAdapter({ idType: 'uuid' })` lanzaba `invalid input syntax for type uuid` en L29 y mostraba un falso 404 en el Admin. `findGlobal` localiza la fila por `globalType`, el bootstrap aplica `defaultValue` (R6.2) y la capacidad opcional `normalizeGlobalTable` migra tablas legacy conservando los datos (id regenerado). `globalType` entra en `knownColumns` y en los tipos generados (`GlobalDocument`). Evidencia: `test/core/unit/global-schema-identity.unit.spec.ts`, `test/local-api/globals-uuid-postgres.int.spec.ts` (live) y `GET /api/globals/site_settings` en `templates/basic` → `{ id: <uuid>, globalType: 'site_settings', ... }`.

> **Corrección (2026-12-15):** en lecturas `draft: true`, `findOperation` aplica el `where` **después** de sustituir la fila base por el snapshot de versión. Antes un slug editado solo en el borrador no coincidía nunca en BD y el preview del frontend daba 404 hasta publicar. Evidencia: `test/core/integration/draft-slug-query.int.spec.ts`.

## Estado actual (implementado salvo pendientes)

- `src/lib/local-api/` expone `getFlexicms()`/`createFlexicms()` y la instancia `flexicms`; `req.flexicms` está disponible en hooks/access.
- `create`, `update`, `delete`, `duplicate`, lecturas, globals y auth están implementados en la Local API; las rutas REST delegan en sus operaciones y conservan su contrato HTTP.
- Uploads implementados: `CreateOptions`/`UpdateOptions` aceptan `file`/`filePath`, hay storage local, serving protegido y `removeUploadFile`. Ver `../upload/spec.md`.
- `packages/db/src/types.ts` expone `distinct?` (L18) como capacidad opcional del adapter; ambos adaptadores lo implementan. `locale`/`fallbackLocale` (L12) están implementados por `../../configuration/localization/` F1–F3 (`test/core/integration/localization-persistence.int.spec.ts`); `overrideLock` (L13) quedó implementado el 2026-12-12 con `../../admin/locked-documents/`.
- Verificación implementada según `tasks.md`: `test/local-api/local-api-test.int.spec.ts` 127/127; suites Versions separadas en `test/core/integration/versions-api-test.int.spec.ts`/`versions-drafts-test.ts`, más joins/uploads/REST HTTP y typecheck/build.

## Brechas frente al contrato

| # | Brecha | Requisito | Estado |
|---|--------|-----------|--------|
| G1 | No existe instancia singleton ni `getFlexicms()` | L1–L3 | ✔ resuelto (`src/lib/local-api/`) |
| G2 | `req.flexicms` no expuesto (solo `{ config }`) | L2–L4 | ✔ resuelto |
| G3 | Pipeline CRUD duplicado/inline en rutas REST | L14–L22, L29–L30 | ✔ resuelto (REST delega) |
| G4 | Auth devuelve `Response`, no datos | L23–L28 | ✔ resuelto (datos + capa HTTP) |
| G5 | `findDistinct` no soportado por adapter | L18 | **Resuelto** (Fase 12): `DatabaseAdapter.distinct` en postgres y mongo |
| G6 | `locale`/`fallbackLocale` | L12 | ✔ resuelto (2026-11-27, `../../configuration/localization/` F1–F3; `test/core/integration/localization-persistence.int.spec.ts`) |
| G7 | `overrideLock` (document locks) | L13 | **Resuelto** (2026-12-12) por `../../admin/locked-documents/` (Fases 1–5) |
| G8 | `duplicateFromID` / `permissions` en `auth` | L14, L23 | ✔ resuelto: `duplicate` (F11) y `permissions` (F13, 2026-12-16, shape fijado + `/api/access`). Uploads ya resueltos |
| G9 | Generación de tipos por documento | L36 | Cerrada (2026-12-12) por `../../typescript/generating-types/`; `GeneratedTypes` en `flexi/types.ts` + overloads en `local-api/types.ts` |
| G10 | `logout`/`refresh` no expuestos como ops locales | §4 decisión | ✔ cerrado por decisión (son capa HTTP) |
| G11 | `draft`/`autosave`, version store, operaciones de versiones y access `readVersions` | L37–L41, `../versions/spec.md` | ✅ Implementado; REST HTTP de Versions aún sin suite E2E |

## Enfoque de implementación

1. **Nueva capa `src/lib/local-api/`** (o `src/lib/operations/`) con las operaciones como funciones reutilizables tipadas, tomando `(config, args)` y devolviendo datos (no `Response`):
   - `find`, `findByID`, `count`, `create`, `update` (ID y where), `delete` (ID y where), `findGlobal`, `updateGlobal`.
   - Auth: `auth`, `login`, `forgotPassword`, `resetPassword`, `unlock`, `verifyEmail`.
   - Extraer cuerpos de `[col].ts`/`[id].ts`/`globals/[global].ts`/`operations.ts` y reutilizar los componentes existentes (access, hooks, select, populate, parseWhere, casting).
2. **Instancia `flexicms`**: un objeto que agrupa las operaciones + `sendEmail`, inicializa DB/`ensureSchema` una vez. `getFlexicms({ config? })` en `src/lib/flexi/index.ts` gestiona el singleton (carga `flexicms.config.ts` por defecto).
3. **`req.flexicms`**: `buildAccessRequest` y `buildHookRequest` reciben la instancia y la inyectan en `req.flexicms` en lugar del ref mínimo.
4. **REST delega**: las rutas actuales se refactorizan para llamar a la Local API y solo formatear la respuesta HTTP (envolturas, errores `{ errors }`, cookies de auth). Esto garantiza parity (spec L31–L33) y deja la suite REST verde como red de seguridad.
5. **Opciones**: `overrideAccess`/`user`/`context`/`showHiddenFields`/`pagination`/`disableErrors`/`disableTransaction` se aceptan en todas las operaciones relevantes.

## Orden sugerido

1. **F1 — Instancia**: `getFlexicms()` singleton + tipos (sustituye `FlexiCmsRef`). Es la base de todo.
2. **F2 — Read ops**: `find`, `findByID`, `count`, `findGlobal` (G3 parcial). Desbloquea `../fields/join/plan.md` y `../queries/*` internos.
3. **F3 — Write ops**: `create`, `update`, `delete`, `updateGlobal`.
4. **F4 — Auth ops**: refactor de `src/lib/auth/operations.ts` para devolver datos + instancia; REST conserva cookies.
5. **F5 — `req.flexicms`**: inyección en access/hooks (G2).
6. **F6 — Refactor REST** para delegar (G3, L33) + ajustes de errores.
7. **F7 — Opciones transversales**: `pagination`, `disableErrors`, `disableTransaction`, `context`, `showHiddenFields` (verificadas por op).
8. **F8 — Tests**: `test/local-api/local-api-test.int.spec.ts` (unit, contra DB de test) + parity con REST (mismo seed, misma query → mismo resultado). `pnpm typecheck` + suite REST verde.
9. **F9 — `joins`**: `resolveJoins` en `find`/`findByID`/`findGlobal` (desbloquea `../fields/join/`).
10. **F10 — Uploads**: `file`/`filePath` en create/update + `removeUploadFile` (contrato en `../upload/spec.md`).
11. **F11 — `duplicate`**: la operación vive en la Local API y `POST /api/{col}/{id}/duplicate` delega; `create` acepta `duplicateFromID`.
12. **F12 — `findDistinct`**: capacidad `distinct` en `DatabaseAdapter` (postgres + mongo) y la operación con el access control de lectura.
13. **F13 — `permissions` (2026-12-16)**: `computePermissions` en `packages/core/src/access/permissions.ts` reutiliza `resolveAccess` sin documentos; `AuthResult.permissions` y `GET /api/{col}/me` incluyen el mapa; endpoint `POST /api/access` (`packages/astro/src/pages/api/access.ts` + `injector/api.ts` + prefijo reservado en el middleware). Evidencia: `test/core/unit/auth-permissions.unit.spec.ts`, `test/core/integration/auth-permissions.int.spec.ts`, `test/astro/integration/access-operation.int.spec.ts`, `pnpm test:permissions` (14/14) y `pnpm test` (763 passed).

G8 quedó cerrado el 2026-12-16 con la F13 (`permissions` en `auth` + `/api/access`). G7 (`overrideLock`) quedó cerrado el 2026-12-12 por `../../admin/locked-documents/`; G6 (L12) y G9 (L36) por `../../configuration/localization/` y `../../typescript/generating-types/`; Versions/Drafts/Autosave (G11) implementado. Resta solo verificación HTTP de Versions.

## Resultado (2026-09-27)

F1–F12 completados y verificados:
- `src/lib/local-api/` con `getFlexicms()`/`createFlexicms`, las 17 operaciones y `handleLocalError`.
- Rutas REST (`[col].ts`, `[col]/[id].ts`, `[col]/count.ts`, `[col]/[id]/duplicate.ts`, `globals/[global].ts`, `src/lib/auth/operations.ts`) delegan en la Local API conservando el contrato HTTP (suites verdes).
- `joins` resueltos en la capa local y uploads (`file`/`filePath`, `removeUploadFile`) integrados con parity REST.
- `duplicate` con acceso `read`+`create`, hooks con `operation: 'duplicate'` (incluido `beforeDuplicate`) y sufijo ` (Duplicated)` con reintentos; cierra el pendiente de `../hooks/fields/`.
- `findDistinct` con `SELECT DISTINCT`/`COUNT(DISTINCT)` en postgres y `distinct` nativo en mongo, reutilizando el `where` y el access de lectura.
- `pnpm typecheck` + `pnpm build` verdes; `test/local-api/local-api-test.int.spec.ts` 127/127; `test/fields/joins-test.int.spec.ts` 22/22; suites REST HTTP y de uploads verdes (ver `tasks.md`).
- Versions/Drafts/Autosave en Local API: `test/core/integration/versions-api-test.int.spec.ts`, `test/core/integration/versions-drafts-test.int.spec.ts`; la parity HTTP específica de Versions sigue pendiente.
- Decisiones de contrato documentadas en `spec.md` § Desviaciones (strip de hidden en lecturas, `findGlobal` con defaults, transacciones en multi-doc, `auth` desde `headers`, `duplicate` sin operación de access propia, `perPage`/`nulls` de `findDistinct`).

## Riesgos

- **Regresión REST** al refactorizar rutas para delegar: mitigar con la suite de REST existente y tests de parity (misma operación vía Local API y vía HTTP → mismo contrato).
- **Semántica de errores divergente**: la Local API lanza; asegurar que REST traduzca correctamente (mensajes canónicos de `src/lib/api/errors.ts`).
- **Singleton vs. multi-config**: la instancia singlón simple puede colisionar si un día hay varias configs (tests/multi-tenant); se mitiga con `getFlexicms({ config })` explícito en scripts.
- **Auth está acoplada a HTTP** (`src/lib/auth/operations.ts` usa `APIContext`, cookies, strategy): separar "devolver datos" de "escribir cookies" sin romper los auth hooks (`beforeLogin`/`afterLogin`/…).
- **`req` inexistente** en llamadas sin HTTP: `buildHookRequest` ya tolera la ausencia; verificar que hooks/access no rompen sin `req` real.
