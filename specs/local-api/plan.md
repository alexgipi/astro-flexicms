# Plan Local API — FlexiCMS

Análisis de la implementación actual frente al contrato (`spec.md`) y enfoque para completar las brechas.

- **Última actualización:** 2026-09-21
- **Estado: implementada (F1–F8 verdes).** Ver `tasks.md` para el checklist; `spec.md` para el contrato.

## Estado actual (implementado)

- **Sin Local API**: no existe `getFlexicms()`, `req.flexicms` ni instancia singleton. `FlexiCmsRef` es una referencia mínima `{ config }` (`src/lib/flexi/context.ts:16`), expuesta por `buildAccessRequest` (`src/lib/access/resolve-access.ts:41`) y `buildHookRequest` (`src/lib/hooks/context.ts:36`).
- **Pipeline CRUD inline en rutas REST** (`src/pages/api/[col].ts` 624 líneas; `[col]/[id].ts`; `[col]/count.ts`; `globals/[global].ts`): access, auth fields, slug, defaults, validación, casting, `where`/`sort`/pagination, `populate`, `select`, hooks de colección/global/campo. No reutilizable desde scripts o componentes.
- **Auth en `src/lib/auth/operations.ts`**: `login/logout/unlock/refresh/verify/me/forgotPassword/resetPassword` devuelven `Response` HTTP (cookies/estrategia acopladas), no datos.
- **DB adapter** (`src/lib/db/types.ts`): `list/count/create/update/delete/transaction?`. No hay `distinct` ni agregaciones.
- Componentes listos para reutilizar: access (`src/lib/access/`), hooks (`src/lib/hooks/{context,collections,globals,fields}.ts`), `parseWhere`+`resolveNestedWhere`, `parseSelect`/`parsePopulate`/`resolveSelectColumns` (`src/lib/select.ts`), `paginationMeta` (`src/lib/pagination.ts`), `buildRecord`/`buildPatch` (`src/lib/casting.ts`), auth fields (`src/lib/auth/fields.ts`), email (`src/lib/auth/email.ts`, `sendEmail`), transacción opcional en adapter.

## Brechas frente al contrato

| # | Brecha | Requisito | Estado |
|---|--------|-----------|--------|
| G1 | No existe instancia singleton ni `getFlexicms()` | L1–L3 | ✔ resuelto (`src/lib/local-api/`) |
| G2 | `req.flexicms` no expuesto (solo `{ config }`) | L2–L4 | ✔ resuelto |
| G3 | Pipeline CRUD duplicado/inline en rutas REST | L14–L22, L29–L30 | ✔ resuelto (REST delega) |
| G4 | Auth devuelve `Response`, no datos | L23–L28 | ✔ resuelto (datos + capa HTTP) |
| G5 | `findDistinct` no soportado por adapter | L18 | Pendiente (requiere agregaciones en adapter) |
| G6 | `locale`/`fallbackLocale` | L12 | Pendiente (requiere i18n) |
| G7 | `overrideLock` (document locks) | L13 | Pendiente (requiere sistema de locks) |
| G8 | Uploads (`filePath`/`file`), `duplicateFromID`, `permissions` | L14, L23 | Pendiente (uploads / duplicate / access-control avanzado) |
| G9 | Generación de tipos por documento | L36 | Pendiente (requiere generador de tipos) |
| G10 | `logout`/`refresh` no expuestos como ops locales | §4 decisión | ✔ cerrado por decisión (son capa HTTP) |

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
8. **F8 — Tests**: `scripts/local-api-test.ts` (unit, contra DB de test) + parity con REST (mismo seed, misma query → mismo resultado). `pnpm typecheck` + suite REST verde.

Pendientes (no bloquean): G5–G9.

## Resultado (2026-09-21)

F1–F8 completados y verificados:
- `src/lib/local-api/` con `getFlexicms()`/`createFlexicms`, las 15 operaciones y `handleLocalError`.
- Rutas REST (`[col].ts`, `[col]/[id].ts`, `[col]/count.ts`, `globals/[global].ts`, `src/lib/auth/operations.ts`) delegan en la Local API conservando el contrato HTTP (suites verdes).
- `pnpm typecheck` + `pnpm build` verdes; `scripts/local-api-test.ts` 57/57; suites de hooks/access/REST verdes (ver `tasks.md`).
- Decisiones de contrato documentadas en `spec.md` § Desviaciones (strip de hidden en lecturas, `findGlobal` con defaults, transacciones en multi-doc, `auth` desde `headers`).

## Riesgos

- **Regresión REST** al refactorizar rutas para delegar: mitigar con la suite de REST existente y tests de parity (misma operación vía Local API y vía HTTP → mismo contrato).
- **Semántica de errores divergente**: la Local API lanza; asegurar que REST traduzca correctamente (mensajes canónicos de `src/lib/api/errors.ts`).
- **Singleton vs. multi-config**: la instancia singlón simple puede colisionar si un día hay varias configs (tests/multi-tenant); se mitiga con `getFlexicms({ config })` explícito en scripts.
- **Auth está acoplada a HTTP** (`src/lib/auth/operations.ts` usa `APIContext`, cookies, strategy): separar "devolver datos" de "escribir cookies" sin romper los auth hooks (`beforeLogin`/`afterLogin`/…).
- **`req` inexistente** en llamadas sin HTTP: `buildHookRequest` ya tolera la ausencia; verificar que hooks/access no rompen sin `req` real.