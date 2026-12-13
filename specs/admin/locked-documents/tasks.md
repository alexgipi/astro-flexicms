# Tasks Locked Documents — Bloqueo de documentos durante la edición

Checklist de ejecución. Ver `plan.md` para brechas/enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-12-13
- **Estado:** ✅ Implementado y verificado (Fases 0–5 completadas; G1–G7 cerrados). `pnpm test:locked-documents` 29/29; `pnpm test` 671/671 (40 omitidos; Mongo `rs0` y Postgres arrancados).

## Fase 0 — Contrato

- [x] Registrar el contrato de locked documents (R1–R7) y su estado en `specs/README.md`.
- [x] Documentar decisiones propias: tabla interna `flexicms_locks`, `overrideLock` default `true` (parity Payload), expiración lazy, GraphQL fuera de alcance.
- [x] Señalar en `../local-api/` que L13/G7 se cierra con esta spec.

## Fase 1 — Config y capa de locks (R1, R2)

- [x] `lockDocuments?: boolean | { duration?: number }` en `Collection`/`Global` (`packages/core/src/flexi/types.ts`) con validación de entero > 0 en `flexi/config-helpers.ts` (el punto donde FlexiCMS valida la config, `defineConfig` solo compone plugins; `locks/config.ts` resuelve `true`/`undefined` → `{ duration: 300 }`).
- [x] Tabla interna `flexicms_locks` en `ensureSchema` (índice único `slug`+`docId`) + registro como colección interna (`registerDirectAccessNames` en Mongo) en `packages/core/src/locks/table.ts` y `collections.ts`.
- [x] Helpers en `packages/core/src/locks.ts`: `getLock`/`resolveLockState`/`acquireLock` (con take-over)/`renewLock`/`releaseLock`/`isLockAlive`, reloj inyectable, expiración lazy con `expiresAt`.

## Fase 2 — Local API (R4)

- [x] `overrideLock?: boolean` en `options` de `update`/`delete`/globals update; default `true`.
- [x] `overrideLock: false` + lock vivo ajeno → `APIError` explícito identificando al lockeador (423), sin tocar datos ni hooks; también por fila en operaciones `where`.
- [x] `lockDocuments: false` no consulta locks; lock propio nunca bloquea.
- [x] `test/core/integration/locked-documents.int.spec.ts`: ciclo completo, expiración, take over, `overrideLock`, globals, `lockDocuments: false`.

## Fase 3 — REST (R4, R5)

- [x] `overrideLock` en `PATCH`/`DELETE` de colecciones y globals (query/body JSON, booleano estricto) vía `packages/core/src/locks/rest.ts`.
- [x] Endpoints del ciclo: `POST`/`GET`/`DELETE` de lock por `{slug}/{id}` y global (`/api/admin/locks/**`), auth obligatoria, solo el dueño renueva/libera; take over sustituye un lock ajeno. Registrados con `injectRoute` en `packages/astro/src/injector/api.ts` (sin inyección, los archivos bajo `pages/` no se montan en la app del consumidor).
- [x] Cobertura HTTP del contrato REST: parser estricto y propagación en los tres handlers, ciclo de endpoints con `runLockEndpoint` y verificación de las rutas inyectadas (patrón + entrypoint existente) en `test/astro/ssr/locked-documents-admin.spec.ts`.

## Fase 4 — Admin (R3, R6)

- [x] Vista de edición consulta el lock en servidor (`resolveLockState`) y renderiza el banner con las tres opciones: View in Read-Only, Take Over, Return to Dashboard.
- [x] Read-Only real: fieldset disabled, submit y autosave apagados (paridad con la vista Trash) en `DocForm.svelte` y `GlobalView.svelte`.
- [x] Isla Svelte: heartbeat periódico (`locks-client.ts`), liberación al salir (`fetch` con `keepalive`; `sendBeacon` no admite DELETE), take over.
- [x] Aviso de lock perdido (take over por otro usuario, detectado en guardado/heartbeat 423) con paso a read-only sin descartar el trabajo en pantalla.
- [x] Catálogo i18n `en`/`es`/`ca`/`fr` de los textos del banner y del aviso de lock perdido.

## Fase 5 — Verificación y cierre

- [x] `test/astro/ssr/locked-documents-admin.spec.ts`: banner con tres opciones, read-only real, aviso de lock perdido y endpoints.
- [x] Script `pnpm test:locked-documents` en verde (29/29; añadidos los tests de inyección de rutas y de lock propio por email).
- [x] `pnpm test` (671/671; 40 omitidos, con Mongo `rs0` y Postgres arrancados), typecheck de core/astro y build del template en verde. El `pnpm typecheck` de la raíz mantiene fallos preexistentes ajenos a esta spec (templates `dist/` y helpers de test).
- [x] Actualizado en el mismo commit: `spec.md` (DoD), `plan.md`/`tasks.md` (Estado), tabla de `specs/README.md`, cierre de la brecha transversal "Document locks" y L13/G7 en `../local-api/`.
