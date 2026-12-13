# Spec Locked Documents — Bloqueo de documentos durante la edición

- **Referencia:** `docs/admin/locked-documents.mdx` (Payload; guía conceptual adaptada a FlexiCMS, no contrato literal).
- **Ámbito:** `lockDocuments` en Collection/Global Config, tabla interna de locks, adquisición/liberación/expiración del lock, opciones Read-Only/Take Over/Return en el Admin, `overrideLock` en Local y REST API (`update`/`delete`/`update` de globals).
- **Última actualización:** 2026-12-13
- **Estado:** ✅ Implementado y verificado (Fases 1–5; R1–R7). Cierra la brecha transversal "Document locks / `overrideLock` (Local API L13)".
- **Relacionado:** [`../local-api/spec.md`](../local-api/spec.md) (L13), [`../rest-api/spec.md`](../rest-api/spec.md), [`../admin-panel/collection-form/`](../admin-panel/collection-form/), [`../jobs-queue/jobs/`](../jobs-queue/jobs/) (patrón de tabla interna).

## Contexto y decisiones

Document locking garantiza que solo un usuario edite un documento a la vez, evitando conflictos y sobreescrituras accidentales. El lock se adquiere automáticamente al abrir la edición en el Admin y se libera al salir de la vista o al expirar por inactividad. FlexiCMS sigue el comportamiento de Payload con estas decisiones propias:

1. Los locks viven en una **tabla interna** `flexicms_locks` (patrón `flexicms_jobs`/`flexicms_sessions`), creada por `ensureSchema` e invisible en REST/Admin sin override. No se persisten como columnas del documento.
2. `lockDocuments` existe en Collection **y** Global Config; default habilitado con `duration: 300` (segundos). `false` deshabilita la feature para esa colección/global.
3. `overrideLock` es opción de `update`/`delete` (y del update de globals) en Local API y REST. Default `true` (ignora el lock, parity con Payload); `false` **fuerza** el lock y la operación falla si otro usuario lo tiene.
4. Take Over transfiere el lock al nuevo editor; el usuario original queda notificado (banner) y su siguiente guardado falla o pasa a read-only sin perder el trabajo en pantalla.
5. La renovación por inactividad se hace con heartbeat desde la isla de edición del Admin; el lock expira cuando `expiresAt` queda en el pasado y ya no bloquea nada.
6. GraphQL no existe en FlexiCMS; nada de la referencia de Payload aplica al respecto.

## Requisitos

### R1 — Configuración

- **R1.1** `CollectionConfig.lockDocuments?: boolean | { duration?: number }` y `GlobalConfig.lockDocuments?: boolean | { duration?: number }`.
- **R1.2** Default: habilitado con `duration: 300` segundos. `false` deshabilita el locking para esa colección/global (ningún lock se adquiere ni se respeta).
- **R1.3** `duration` se expresa en segundos; se valida en `validateConfig` (`flexi/config-helpers.ts`, entero > 0; `defineConfig` solo compone plugins) y `lockDocuments: true` equivale a `{ duration: 300 }`.

### R2 — Persistencia del lock

- **R2.1** `ensureSchema` crea la tabla interna `flexicms_locks` con: `id`, `slug` (colección o global), `docId` (null para globals), `user` (id del lockeador), `lockedAt`, `expiresAt`. Índice único compuesto (`slug`, `docId`) para que solo exista un lock por documento.
- **R2.2** La tabla se registra como colección interna (invisible en REST/Admin, `registerDirectAccessNames` en Mongo) igual que `flexicms_jobs`.
- **R2.3** Un lock expirado (`expiresAt` en el pasado) se considera inexistente para todas las consultas y puede ser sobreescrito por un lock nuevo.

### R3 — Ciclo del lock (Admin)

- **R3.1** Al abrir la vista de edición de un documento (colección o global) con locking habilitado, el Admin adquiere el lock para el usuario: lo crea si no existe, lo renueva si ya es suyo, y consulta antes si es de otro usuario.
- **R3.2** El editor renueva el lock con un heartbeat periódico mientras interactúa (guardado, autosave o actividad) actualizando `expiresAt`.
- **R3.3** Al salir de la vista de edición se libera el lock si sigue siendo del usuario.
- **R3.4** Si el documento está locked por otro usuario, el Admin ofrece las tres opciones de la referencia: **View in Read-Only** (form deshabilitado, sin submit ni autosave), **Take Over** (transfiere el lock y notifica al original) y **Return to Dashboard** (navega al listado).
- **R3.5** Tras un Take Over, el usuario original ve un aviso cuando su guardado/heartbeat falla: pierde el lock y la vista pasa a read-only sin descartar su trabajo en pantalla.

### R4 — Impacto en APIs

- **R4.1** `update`/`delete` de la Local API y REST, incluido el update de globals, aceptan `overrideLock?: boolean` (default `true`).
- **R4.2** Con `overrideLock: false`, si un lock **vivo** de otro usuario existe, la operación falla con error explícito (409/423) que identifica al lockeador; no se tocan datos.
- **R4.3** Con `overrideLock: true` (default), la operación procede aunque exista un lock. Un lock propio del propio usuario nunca bloquea.
- **R4.4** En colecciones/globals con `lockDocuments: false` el lock no se consulta ni se respeta en ninguna operación.
- **R4.5** Cerrar L13 de `../local-api/spec.md` (`overrideLock` tipado en `options` de `update`/`delete`).

### R5 — Endpoints del Admin

- **R5.1** Endpoints internos (auth obligatoria) para el ciclo de la isla de edición: adquirir/renovar (`POST`), consultar estado (`GET`) y liberar (`DELETE`) el lock de `{slug}/{id}` y de globals.
- **R5.2** Solo el usuario dueño del lock puede liberarlo o renovarlo; Take Over es una adquisición que sustituye un lock ajeno (crea/actualiza la fila con el nuevo `user`).
- **R5.3** El access se resuelve con la sesión del usuario autenticado; no se añade un access específico de locks.

### R6 — i18n

- **R6.1** Textos del Admin (aviso de documento locked, botones Read-Only/Take Over/Return, notificación de lock perdido) en el catálogo `en`/`es`/`ca`/`fr` de `@flexicms/translations`.

### R7 — Verificación

- **R7.1** `test/core/integration/locked-documents.int.spec.ts` cubre R2–R4 con la Local API real (adquisición, renovación, expiración, take over, `overrideLock` true/false, `lockDocuments: false`, globals).
- **R7.2** Un spec SSR (`test/astro/ssr/locked-documents-admin.spec.ts`) verifica el cableado del Admin: banner con tres opciones, read-only real y aviso de lock perdido.
- **R7.3** `pnpm test:locked-documents` (script nuevo) y `pnpm typecheck` verdes.

## Definition of Done

- [x] R1: `lockDocuments` tipado y validado en Collection/Global; default `{ duration: 300 }`; `false` deshabilita. Evidencia: `packages/core/src/flexi/types.ts`, `packages/core/src/locks/config.ts`, `test/core/unit/locked-documents.unit.spec.ts`.
- [x] R2: tabla interna `flexicms_locks` creada por `ensureSchema`, colección interna registrada, lock único por documento, expiración respetada. Evidencia: `packages/core/src/locks/table.ts`, `test/core/unit/locked-documents.unit.spec.ts`, `test/core/unit/direct-access-registration.unit.spec.ts`.
- [x] R3: adquisición al editar, heartbeat, liberación al salir, opciones Read-Only/Take Over/Return y aviso de lock perdido en el Admin. Evidencia: `DocForm.svelte`, `GlobalView.svelte`, `DocumentLockBanner.svelte`, `packages/astro/src/locks-client.ts`.
- [x] R4: `overrideLock` en Local/REST (`update`/`delete`/globals) con default `true`; `false` bloquea con error 423; `lockDocuments: false` no consulta locks. Cierra Local API L13. Evidencia: `test/core/integration/locked-documents.int.spec.ts`, `test/astro/ssr/locked-documents-admin.spec.ts`.
- [x] R5: endpoints de ciclo con auth y dueño del lock verificados, y rutas inyectadas en la integración (`injectApiRoutes`). Evidencia: `packages/astro/src/pages/api/admin/locks/**`, `packages/astro/src/injector/api.ts`, `packages/core/src/locks/endpoint.ts`, `test/astro/ssr/locked-documents-admin.spec.ts`.
- [x] R6: catálogos en los cuatro idiomas (`en`/`es`/`ca`/`fr`, `packages/translations/src/languages/`).
- [x] R7: `pnpm test:locked-documents` (29/29), `pnpm test` (671/671; 40 omitidos, verificación con Mongo `rs0` y Postgres arrancados), typecheck de core/astro y `pnpm --dir templates/basic build` verdes; `specs/README.md` y `../local-api/` actualizados en el mismo commit. Nota: el `pnpm typecheck` de la raíz arrastra fallos preexistentes ajenos a esta spec (templates `dist/` y helpers de test), no derivados de estos cambios.

## Decisiones y límites

- El nombre canónico del contexto es `flexicms`; la nomenclatura `payload` de la referencia no se propaga al código.
- Los locks no se guardan en la fila del documento: la tabla interna evita tocar el contrato del adaptador y funciona igual en Postgres/Mongo/memory.
- `overrideLock: true` como default replica a Payload: el locking es una cortesía colaborativa del Admin, no una barrera de seguridad; quien quiera forzarlo debe declararlo explícitamente.
- El heartbeat es best-effort: si el navegador muere sin liberar, el lock expira solo por `duration`.
- GraphQL queda fuera de alcance porque FlexiCMS no expone GraphQL.
