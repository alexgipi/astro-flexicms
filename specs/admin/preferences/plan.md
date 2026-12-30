# Plan Admin Preferences — Preferencias por usuario del Admin Panel

Análisis de brechas frente al contrato (`spec.md`).

- **Última actualización:** 2026-12-30
- **Estado:** 📐 Propuesta — contrato y enfoque definidos; sin implementación

## Decisiones base (2026-12-30)

- **D1 — Tabla interna frente a cookies/session:** las preferencias pasan a `flexicms_preferences` (patrón `flexicms_locks`/`flexicms_jobs`), fuente de verdad para autenticados. Motivo: la referencia exige persistencia por usuario cross-device; el modelo actual es device-local y las de columnas ni siquiera persisten (G2). Coste asumido: una consulta por request en las vistas del Admin (mitigada con una única query, R5.3).
- **D2 — API por clave:** `GET`/`PUT`/`DELETE` por `key` en vez de la REST de colecciones por id de Payload. Motivo: es el modo de consumo del hook de la referencia, evita la indirección de id y encaja con el patrón de rutas dedicadas de tablas internas (`/api/flexicms-jobs/*`).
- **D3 — Dos superficies, un store:** el endpoint Admin `/api/admin/preferences` (ya existente, session del Admin) se conserva y crece; la REST parity vive en `/api/flexicms-preferences` con prefijo reservado. Ambas delegan en el mismo módulo de store de `@flexicms/core` (como locks: endpoints Admin + operaciones core).
- **D4 — Módulo Svelte en vez de hook React:** el equivalente de `usePreferences` es un módulo async `@flexicms/astro/preferences` (`getPreference`/`setPreference`/`deletePreference`), consumible por islas built-in y componentes custom vía dependencia del proyecto.
- **D5 — Fallback anónimo mínimo por cookie:** solo `LANGUAGE_KEY` y `ADMIN_THEME_KEY` siguen siendo cookie sin sesión (parity con `../i18n/` R6/R8: selector en login/forgot y tema en pantallas públicas); autenticado, el server manda y la cookie se refresca best-effort. El resto de claves deja de funcionar anónimamente.
- **D6 — Sanitizers para claves conocidas, pase libre para custom:** las claves built-in conservan su validación actual (columnas contra campos de la colección, vista en uploads, idioma/locale/tema habilitados); cualquier otra clave pasa con solo validar formato/longitud/tamaño. Motivo: desbloquea el caso de uso central de la referencia sin perder las garantías existentes.
- **D7 — Seed best-effort desde cookie:** en el primer uso autenticado, los valores de cookie built-in existentes siembran el store si aún no hay fila, para que la actualización no resetee la configuración de los usuarios.

## Estado actual y brechas (2026-12-30)

Implementación actual: `packages/core/src/preferences.ts` (constantes de claves + sanitizers, sin almacenamiento) y `packages/astro/src/pages/api/admin/preferences.ts` (`PUT` único con whitelist; persiste en cookies para sidebar/nav/chat/livePreview/idioma/locale/tema y en `Astro.session` para columnas/vista).

| Gap | Requisitos | Estado | Evidencia |
| --- | --- | --- | --- |
| G1 — Sin almacenamiento por usuario | R1, R2 | ❌ Todo es cookie del navegador o `Astro.session`: nada sobrevive un cambio de dispositivo ni queda asociado al usuario. | `packages/astro/src/pages/api/admin/preferences.ts` (`cookies.set`/`session?.set`), `packages/core/src/preferences.ts` |
| G2 — Columnas/vista no persisten de facto | R1, R5.1 | ❌ Dependen de `Astro.session`, pero el template no configura driver de session (Astro no provee session sin config y los guards `?.` lo saltan en silencio); los tests stubbean `session: undefined`. | `packages/astro/src/pages/admin/c/[collection].astro` (~L115), `templates/basic/astro.config.mjs`, `test/astro/ssr/*.spec.ts` |
| G3 — Whitelist bloquea claves custom | R3.4 | ❌ Cualquier clave fuera de la lista se rechaza con 400 `key no permitida`; los componentes custom no pueden guardar preferencias (el caso de uso central de la referencia). | `packages/astro/src/pages/api/admin/preferences.ts` (última línea) |
| G4 — Sin lectura ni borrado | R3.2, R3.3 | ❌ Solo existe `PUT`; no hay `GET` por clave ni `DELETE`. | `packages/astro/src/pages/api/admin/preferences.ts` |
| G5 — Sin REST parity | R4 | ❌ No existe `/api/flexicms-preferences` ni el prefijo reservado. | `packages/astro/src/middleware.ts` (`RESERVED_API_PREFIXES`), `packages/astro/src/injector/api.ts` |
| G6 — Sin hook cliente | R6 | ❌ 11 call sites repiten `fetch('/api/admin/preferences', …)` ad-hoc; nada reutilizable para componentes custom. | `Sidebar.svelte`, `SideBarToggle.svelte`, `ChatToggle.svelte`, `AccountSettings.svelte`, `CollectionView.svelte`, `DocForm.svelte`, `svelte-i18n.svelte.ts`, `svelte-locale.svelte.ts` |
| G7 — Collapsed no persiste | R5.2 | ❌ El estado colapsado de `array`/`blocks`/`collapsible` vive en `$state` en memoria y se pierde al navegar. | `packages/astro/src/components/admin/ArrayEditor.svelte`, `BlockEditor.svelte`, `CollapsibleRow.svelte` |
| G8 — SSR device-local | R5.3, R5.6 | ❌ El render inicial lee cookies (idioma/tema/locale) y session (columnas), no un store por usuario; sin migración desde los valores actuales. | `packages/astro/src/pages/admin/**`, `packages/astro/src/i18n.ts` |

## Enfoque de implementación (por fases)

1. **F1 — Store core (R1, R2):** `packages/core/src/preferences/` con la tabla interna (`table.ts`, patrón `locks/table.ts`: `key`/`userValue`/`userRelationTo`/`value` json + único compuesto) enganchada a `ensureSchema`, registro de colección interna (`registerDirectAccessNames`) y módulo de operaciones tipadas (`get`/`set` upsert/`delete`/`list` por par de usuario) con validación de clave/valor. Unit tests del store.
2. **F2 — API Admin (R3):** `PUT` existente delega en el store; nuevos `GET`/`DELETE /api/admin/preferences/[key]`; auth obligatoria (401) salvo claves anónimas; claves arbitrarias + sanitizers built-in; rutas en `injectApiRoutes`.
3. **F3 — REST parity (R4):** `/api/flexicms-preferences` (lista propia) y `/api/flexicms-preferences/[key]` (`GET`/`PUT`/`DELETE`, body `{ value }`); `flexicms-preferences` en `RESERVED_API_PREFIXES`; integration tests con dos usuarios.
4. **F4 — Hook cliente (R6):** `@flexicms/astro/preferences` (export del paquete) con `getPreference`/`setPreference`/`deletePreference` + pub/sub del mismo tab; refactor de los 11 call sites de las islas (mismo wire format, sin cambio de comportamiento).
5. **F5 — Built-ins (R5):** SSR lee del store con una única consulta por vista (columnas+vista, idioma/locale/tema, collapsed/live-preview); escrituras por el hook; cookies anónimas solo idioma/tema (R5.5); seed desde cookie (R5.6); collapsed de `array`/`blocks`/`collapsible` por documento (R5.2) con restauración en `DocForm`/`GlobalView`.
6. **F6 — Docs e i18n (R7):** `docs-flexicms/admin/preferences.md` (use cases, tabla, APIs, ejemplo Svelte del `ColorPicker`); strings nuevos en `en`/`es`/`ca`/`fr`.
7. **F7 — Verificación y cierre (R8):** script `pnpm test:preferences`, specs SSR/integración completos, typechecks core/astro, build del template y actualización de `spec.md` (DoD), `tasks.md` y `specs/README.md` en el mismo commit.

## Orden sugerido y dependencias entre fases

- F1 es prerrequisito de F2–F5 (store y tabla).
- F2 es prerrequisito de F3 (semántica compartida) y de F4 (el hook consume el endpoint).
- F3 y F4 pueden avanzar en paralelo tras F2.
- F5 necesita F4 (las islas escriben vía hook) y es la fase con más superficie: puede dividirse en F5a (SSR + cookies anónimas + seed) y F5b (collapsed) si conviene.
- F6 puede prepararse en paralelo; F7 cierra.

## Riesgos y mitigaciones

- **Consulta extra por request en cada vista del Admin:** mitigada con una sola query por vista (R5.3) y solo con las claves necesarias; el store es una tabla minúscula indexada por usuario.
- **Regresión de i18n (preferencia anónima R6/R8 de `../i18n/`):** las claves anónimas siguen aceptadas sin sesión y los tests de i18n (`admin-i18n-ssr.spec.ts`) se ejecutan como regresión en F7.
- **Pérdida de configuración al actualizar:** seed best-effort desde cookie (D7/R5.6) + tests.
- **Abuso de claves custom (payloads gigantes):** límite de 32 KiB por value y 128 chars por key validados server-side (R1.3/R3.4).
- **Rutas reservadas:** `flexicms-preferences` en `RESERVED_API_PREFIXES` antes de inyectar la ruta (si no, el middleware responde 404 `Unknown collection` antes de llegar al handler).
- **Comportamiento anónimo inesperado:** el `PUT` actual no exige auth (solo escribe cookies); tras F2 devuelve 401 para claves no anónimas — cambio intencional documentado en la doc de usuario.

## Notas de verificación

- `pnpm test:preferences` (unit + integración + SSR de la spec).
- `pnpm --filter @flexicms/core typecheck`, `pnpm --filter @flexicms/astro typecheck`.
- Regresión: `pnpm test:ssr` (incluye `admin-i18n-ssr.spec.ts`, `admin-theme.spec.ts`, `live-preview-preferences.spec.ts`), `pnpm --filter @flexicms/translations test`.
- `pnpm --dir templates/basic typecheck` y `build`.
