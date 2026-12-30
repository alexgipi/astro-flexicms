# Tasks Admin Preferences — Preferencias por usuario del Admin Panel

Checklist de ejecución. Ver `plan.md` para el enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-12-30
- **Estado:** 📐 Propuesta — contrato y enfoque definidos; sin implementación

## Fase F1 — Store core: tabla interna + operaciones (R1, R2)

- [ ] `packages/core/src/preferences/table.ts`: tabla `flexicms_preferences` (`key`/`userValue`/`userRelationTo` text + `value` json) con índice único compuesto (`userRelationTo`, `userValue`, `key`), creada/sincronizada desde `ensureSchema` (patrón `locks/table.ts`).
- [ ] Registro como colección interna invisible a `/api/[col]` y al Admin, con `registerDirectAccessNames` en Mongo (como `flexicms_jobs`/`flexicms_locks`).
- [ ] `packages/core/src/preferences/store.ts`: operaciones tipadas `get`/`set` (upsert preservando `createdAt`)/`delete`/`list` scopeadas al par (`userRelationTo`, `userValue`), con validación de clave (`^[a-zA-Z0-9][a-zA-Z0-9\-_.:]{0,127}$`), valor JSON y límite de 32 KiB.
- [ ] Unit tests del store (upsert/`createdAt`, unicidad, validaciones) en `test/core/unit/preferences-store.unit.spec.ts` (o `packages/core/tests/`).

## Fase F2 — API Admin (R3)

- [ ] `PUT /api/admin/preferences` delega en el store para autenticados; 401 sin sesión salvo claves anónimas (`LANGUAGE_KEY`, `ADMIN_THEME_KEY`) que siguen escribiendo cookie httpOnly.
- [ ] Nuevos `GET` y `DELETE /api/admin/preferences/[key]` (`{ value }` | 404; DELETE idempotente) con auth.
- [ ] Quitar la whitelist: claves arbitrarias con la validación de F1; los sanitizers built-in se mantienen (columnas contra campos de la colección + colección existente, vista `list`/`grid` en uploads, idioma/locale habilitados en config, tema, shape del sidebar).
- [ ] Rutas inyectadas en `packages/astro/src/injector/api.ts`.

## Fase F3 — REST parity (R4)

- [ ] `GET /api/flexicms-preferences` (listado de las propias del llamador, shape find) y `GET/PUT/DELETE /api/flexicms-preferences/[key]` (body `{ value }` en PUT), auth obligatoria sin excepciones.
- [ ] `flexicms-preferences` en `RESERVED_API_PREFIXES` (`packages/astro/src/middleware.ts`).
- [ ] Integration tests (`test/core/integration/preferences.int.spec.ts`): aislamiento con dos usuarios, upsert/get/delete, 401 anónimo vs claves anónimas del endpoint Admin, REST parity.

## Fase F4 — Hook cliente (R6)

- [ ] Export `@flexicms/astro/preferences` (`packages/astro/src/preferences-client.ts` o equivalente): `getPreference`/`setPreference`/`deletePreference` async sobre la API Admin, con pub/sub del mismo tab para `set`/`delete`.
- [ ] Refactor de los call sites ad-hoc al módulo: `Sidebar`, `SideBarToggle`, `ChatToggle`, `AccountSettings`, `CollectionView`, `DocForm`, `svelte-i18n.svelte.ts`, `svelte-locale.svelte.ts` (mismo wire format; el idioma sigue sincronizando islas vía `admin-i18n-sync.ts`).

## Fase F5 — Preferencias built-in (R5)

- [ ] SSR con una única consulta por vista: listado (columnas estado+orden y modo de vista), layout (idioma/locale/tema) y edición (collapsed/live-preview) leen del store del usuario autenticado; `Astro.session` deja de usarse para preferencias.
- [ ] Escrituras built-in vía hook (R5.4); cookies anónimas solo para `LANGUAGE_KEY`/`ADMIN_THEME_KEY` (R5.5), refrescadas best-effort autenticado.
- [ ] Seed best-effort desde cookie en el primer uso autenticado cuando no hay fila (R5.6).
- [ ] Collapsed de `array`/`blocks`/`collapsible` persistido por documento+campo (clave `flexicms-admin-collapsed-*`, `Record<rowId | path, boolean>`), restaurado al reabrir y tolerante a documentos nuevos sin guardar (R5.2).
- [ ] Specs SSR (`test/astro/ssr/preferences-admin.spec.ts` o equivalente): columnas+vista desde el store en el template sin session driver, tema/idioma SSR, collapsed restaurado en `DocForm`.

## Fase F6 — Docs e i18n (R7)

- [ ] `docs-flexicms/admin/preferences.md`: use cases, shape de la tabla interna, APIs Admin/REST y ejemplo Svelte del hook (equivalente del `ColorPicker` con `last-used-colors`).
- [ ] Strings nuevos del Admin en `packages/translations/src/languages/` (`en`/`es`/`ca`/`fr`).

## Fase F7 — Verificación y cierre (R8, DoD)

- [ ] Script `pnpm test:preferences` en la raíz y suite en verde (unit + integración + SSR).
- [ ] Regresiones: `pnpm test:ssr` (incluye `admin-i18n-ssr.spec.ts`, `admin-theme.spec.ts`, `live-preview-preferences.spec.ts`), `pnpm --filter @flexicms/translations test`.
- [ ] `pnpm --filter @flexicms/core typecheck`, `pnpm --filter @flexicms/astro typecheck`, `pnpm --dir templates/basic typecheck` y `build`.
- [ ] Cerrar DoD de `spec.md`, actualizar `plan.md`, `tasks.md` y `specs/README.md` en el mismo commit.
