# Plan Locked Documents — Bloqueo de documentos durante la edición

Brechas frente al contrato de `spec.md` y enfoque de implementación. `specs/README.md` es la fuente de progreso.

- **Última actualización:** 2026-12-13
- **Estado:** ✅ Implementado y verificado (Fases 0–5 completadas; G1–G7 cerrados). `pnpm test:locked-documents` 29/29; `pnpm test` 671/671 (40 omitidos; con Mongo `rs0` y Postgres arrancados).

## Estado actual

- Implementado el sistema completo: `lockDocuments` en `Collection`/`Global`, tabla interna `flexicms_locks` (`packages/core/src/locks/table.ts`), helpers con reloj inyectable (`packages/core/src/locks.ts`), `overrideLock` en `update`/`delete`/`updateGlobal` (`local-api/operations.ts`) y en REST, endpoints `/api/admin/locks/**` (inyectados en `injector/api.ts`) y ciclo en el Admin (`DocumentLockBanner.svelte` + `locks-client.ts`).
- Se cerró la brecha transversal **"Document locks — `overrideLock` (Local API L13)"**: `specs/README.md` y `../local-api/` (L13/G7) reflejan el cierre en el mismo commit.
- El `lockUntil` de auth (`packages/core/src/auth/password.ts`) y el "Force Unlock" del panel siguen siendo bloqueo de cuenta; no se confunden con los locks de documento.
- Referencia seguida: `docs/admin/locked-documents.mdx` (config `lockDocuments`/`duration`, ciclo Read-Only/Take Over/Return, `overrideLock` con default `true`). Infraestructura reutilizada: patrón `flexicms_jobs` y catálogo `@flexicms/translations`.
- 2026-12-13: corregido el registro de rutas de los endpoints del ciclo (`injector/api.ts`) y unificada la identidad del lockeador (`lockUserId`) entre la capa de locks, la Local API y los endpoints; el spec SSR comprueba ahora la inyección real, no solo el código fuente.

## Brechas frente al contrato

| # | Brecha | Requisitos | Estado |
| --- | --- | --- | --- |
| G1 | `lockDocuments` en tipos de Collection/Global + validación | R1 | ✔ resuelto (`flexi/types.ts`, `locks/config.ts`, `flexi/config-helpers.ts`; `test/core/unit/locked-documents.unit.spec.ts`). |
| G2 | Tabla interna `flexicms_locks` + expiración | R2 | ✔ resuelto (`locks/table.ts`, enganche en `collections.ts`; tests unit + registro directo). |
| G3 | Ciclo del Admin: adquirir/heartbeat/liberar + Read-Only/Take Over/Return + aviso de lock perdido | R3 | ✔ resuelto (`DocForm.svelte`, `GlobalView.svelte`, `DocumentLockBanner.svelte`, `locks-client.ts`). |
| G4 | `overrideLock` en Local API y REST (update/delete/globals) | R4 | ✔ resuelto; cierra Local API L13 (G7 de `../local-api/plan.md`). |
| G5 | Endpoints del ciclo con auth y dueño del lock | R5 | ✔ resuelto (`/api/admin/locks/**` + `locks/endpoint.ts`). |
| G6 | Textos i18n del Admin | R6 | ✔ resuelto (`en`/`es`/`ca`/`fr`). |
| G7 | Cobertura ejecutable | R7 | ✔ resuelto (`pnpm test:locked-documents` 29/29, `pnpm test` 671/671; 40 omitidos). |

## Enfoque y límites

- **Persistencia**: tabla interna `flexicms_locks` con índice único (`slug`, `docId`), creada por `ensureSchema` al estilo `flexicms_jobs`; nada en la fila del documento, para no tocar el contrato del adaptador y funcionar igual en memory/Postgres/Mongo.
- **Capa de locks en core**: helpers puros (`getLock`, `acquireLock`, `renewLock`, `releaseLock`, `isLockAlive`) sobre el adapter, con reloj inyectable para tests de expiración (patrón del fake memory con `newId`/clock). Take Over = `acquireLock` con sustitución de `user`.
- **`overrideLock` se resuelve en `operations.ts`** antes del pipeline de escritura (también por fila en los bulk): con `false` y un lock vivo ajeno, `APIError(423)` —status elegido sobre 409 por ser "locked"— sin ejecutar hooks; default `true` no consulta. En globals, mismo punto en `updateGlobal`. El usuario se toma de `options.user.id`.
- **Validación**: FlexiCMS no valida en `defineConfig` (solo compone plugins); `lockDocuments.duration` se valida en `flexi/config-helpers.ts` a través de `validateConfig` → `ensureSchema`, con el mismo patrón que otros enteros positivos. Los defaults se resuelven perezosamente en `locks/config.ts`, sin mutar la config de usuario.
- **Admin (SSR-first)**: la vista de edición consulta el estado del lock en servidor (`resolveLockState`) y renderiza el banner con las tres opciones; la isla Svelte hace el heartbeat, la liberación al salir con `fetch(..., { keepalive: true })` (`sendBeacon` no admite DELETE) y el aviso de lock perdido cuando el guardado/heartbeat recibe un 423.
- **REST**: `overrideLock` llega como query/body JSON en `PATCH`/`DELETE` de colecciones y globals, validado como booleano estricto por `locks/rest.ts`; el body prevalece sobre la query y se elimina del payload de escritura. Internal endpoints bajo `/api/admin/locks/**` (el middleware de `/api/admin/*` ya resuelve la sesión).
- La expiración es lazy (consulta `expiresAt`); no hace falta un barrido periódico, aunque un `DELETE` oportunista de locks expirados al adquirir es bienvenido.
- GraphQL queda fuera de alcance (FlexiCMS no expone GraphQL).
