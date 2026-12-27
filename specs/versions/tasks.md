# Tasks Versions, Drafts y Autosave — FlexiCMS

Checklist de ejecución. Ver `plan.md` para brechas y `spec.md` para el contrato.

- **Última actualización:** 2026-12-26
- **Estado:** ✅ Implementada y verificada (2026-12-26): paridad Autosave→Publish, schedulePublish, Local API/REST HTTP E2E (test/rest-api/versions-rest.int.spec.ts), adapters PG+Mongo live (pnpm test:versions 16/16) y QA Admin lista/compare/teclado/responsive; riesgos residuales documentados (uploads en draft siguen devolviendo 400 hasta política de storage versionado; revisiones autosave monotónicas cubren escritores fuera de orden).

## Fase 1 — Config y persistencia (V1–V2)

- [x] Tipar y validar `versions` en Collection/Global (`true` u objeto), retención y `drafts` (`src/lib/flexi/types.ts`, `config-helpers.ts`).
- [x] Tipar opciones `validate`, `schedulePublish` y `autosave` con sus defaults documentados (`src/lib/versions/config.ts`). (`localizeStatus` fue tipada aquí y retirada en F4 de `configuration/localization`.)
- [x] Definir almacenes separados collection/global y persistir snapshots completos (UUID, `parent`, `autosave`, timestamps) en `packages/db/src/{postgres,mongo}.ts`.
- [x] Persistir metadata de atribución user/system en `src/lib/versions/store.ts`.
- [x] Implementar `maxPerDoc` (default 100, 0 ilimitado) y `max` global sin default (`src/lib/versions/store.ts`).
- [x] Integrar schemas/stores en PostgreSQL y Mongo (`ensureVersionStore`); PostgreSQL agrupa document+snapshot+retención en la transacción cuando existe, Mongo usa escrituras secuenciales.
- [x] Mongo live/conformance y migración de una base con historial previo: requieren entorno Mongo y rollout QA (`pnpm test:versions:adapter` permite habilitar Mongo con `MONGO_URI`). *Evidencia 2026-12-26: `versions-adapter.int.spec.ts` ejecutado con PostgreSQL real y `mongod` temporal (`MONGO_URI` en puerto alternativo): índices unique/disableUnique, arrays vacíos, version store y ciclos autosave verificados; `pnpm test:versions` 16/16 (el schema del store no cambió, no hay migración nueva de historial).*
- [x] Implementar `versionsSuffix` en PostgreSQL sin filtrarlo al interface genérico (`PostgresAdapterOptions`).

## Fase 2 — Access y operaciones Local API (V3)

- [x] Añadir `readVersions` para Collection/Global y cubrir `overrideAccess`, usuario y errores (`src/lib/versions/operations.ts`).
- [x] Implementar `findVersions`, `findVersionByID`, `restoreVersion`.
- [x] Implementar `findGlobalVersions`, `findGlobalVersionByID`, `restoreGlobalVersion`.
- [x] Cubrir paginación/query options, `depth` y `showHiddenFields`; `locale`/`fallbackLocale` implementados por `../configuration/localization/` F3 (L12/R17/R18), con snapshots presentados al locale pedido (`test/core/integration/localization-persistence.int.spec.ts`).
- [x] Restore exige lectura permitida de la versión y permiso update del documento; conserva historial y registra el estado restaurado.

## Fase 3 — Drafts y `_status` (V4–V5)

- [x] Inyectar `_status` únicamente con Drafts, default `draft`, valores `draft`/`published` y merge de configuración (`src/lib/versions/status.ts`).
- [x] `_status` inyectado con `admin.components.Field = false` y sin `admin.position: 'sidebar'` (paridad Payload; merge de `admin`/`components` para no perderlo al personalizar), oculto del formulario Admin (`packages/core/src/versions/status.ts`, `packages/core/src/admin/field-access.ts`, `test/versions/versions-config-test.int.spec.ts`, `test/core/unit/field-access.unit.spec.ts`).
- [x] Aplicar primer create, updates draft, writes normales, publish y lecturas `draft: true` en colecciones/globals.
- [x] Permitir documentos parciales sin saltar el pipeline; `drafts.validate` controla checks required (`src/lib/validation.ts`).
- [x] Aplicar el pipeline Local API a colecciones y globals (`test/core/integration/versions-drafts-test.int.spec.ts`).
- [x] Un campo string `unique` vacío no bloquea otros drafts incompletos; PostgreSQL/Mongo conservan unicidad para valores no vacíos y migran el índice anterior (`packages/db/src/postgres.ts`, `packages/db/src/mongo.ts`, `test/versions/versions-adapter.int.spec.ts`).
- [x] Soportar documentos legados sin `_status`; documentar los ejemplos de Access Control en `specs/versions/spec.md`.
- [x] Implementar revert-to-published conservando snapshots anteriores (restore de la publicación vigente).
- [x] El badge Draft/Changed/Published y la acción Revert reflejan el estado activo tras Publish, sin quedarse con los props SSR iniciales (`test/astro/ssr/versions-admin-test.spec.ts`).
- [x] Actualizar `specs/fields/default-fields/` y `specs/access-control/` para el contrato implementado.
- [x] Con `_status` localizado (R6.1), `revertVersionId` se resuelve en el locale activo del Admin para que "Changed" y "Revert to published" aparezcan tras el primer autosave post-publicación (`isPublishedForLocale`, `test/core/integration/localization-status.int.spec.ts`).

## Fase 4 — REST (V3/V5)

- [x] Añadir `draft` a POST/PATCH/GET de colecciones y POST/GET globals con parser boolean (`src/lib/versions/rest.ts`).
- [x] Añadir `autosave` a operaciones REST de update de colección/global.
- [x] Añadir GET list/by-ID y POST restore para colecciones y globals.
- [x] Mantener la envoltura de errores y delegar todas las operaciones en Local API.
- [x] Añadir cobertura HTTP de query params, access, estados y respuestas (parser y Local API sí tienen unit tests). *Evidencia 2026-12-26: `test/rest-api/versions-rest.int.spec.ts` (4 tests: ciclo draft/publish/autosave revisión 200→100, listado/detalle/restore de colección y global, paridad Local API, errores 400/404/403 y `drafts.validate` explícito vs autosave).*

## Fase 5 — Autosave (V5–V6)

- [x] Implementar argumento `autosave` en updates y metadata `autosave: true`.
- [x] Reutilizar/actualizar una versión de autosave por ciclo draft y guardar `autosaveBaseVersionId` (`src/lib/versions/store.ts`, `test/core/integration/versions-store-test.int.spec.ts`).
- [x] Publicar cierra el ciclo actual sin reemplazar su autosave histórico; la edición posterior inicia un nuevo autosave y las siguientes lo reutilizan, en colecciones y globals (`test/core/integration/versions-drafts-test.int.spec.ts`).
- [x] `DocForm`/`GlobalView`: debounce configurable default 800 ms, indicadores y estados guardando/guardado/error.
- [x] Con Drafts, exponer Save Draft/Publish/Unpublish/Revert; respetar `showSaveDraftButton` default false.
- [x] Revisiones autosave obsoletas no pisan snapshots nuevos; `test/core/integration/versions-drafts-test.int.spec.ts` prueba requests 100→200→150.
- [x] El cambio de `_status` por Publish no dispara autosave; Publish repetido sin cambios no genera otra versión en DocForm ni en GlobalView (`src/lib/versions/admin-state.ts`, `test/astro/ssr/versions-admin-test.spec.ts`).
- [x] Tras el primer autosave de un documento publicado, el Admin muestra Changed y mantiene “Revert to published”; el historial combina badges Autosave + Current Draft o Autosave + Draft según el ciclo (`src/lib/versions/admin-state.ts`, páginas Admin de versions, `test/astro/ssr/versions-admin-test.spec.ts`).
- [x] En collections con Drafts, el botón Crear del listado crea por POST y navega directamente al editor sin renderizar `/create`; las visitas directas/contextuales conservan el formulario, el prefill y el fallback de validación (`src/components/admin/CollectionView.svelte`, `src/pages/admin/c/[collection]/create.astro`, `src/components/admin/DocForm.svelte`, `test/astro/ssr/ssr-check-collection-view.spec.ts`, `test/astro/ssr/versions-admin-test.spec.ts`, `test/core/integration/versions-drafts-test.int.spec.ts`). Upload collections mantienen su creación manual.
- [x] Un autosave fallido no se reintenta ni repite el toast con el mismo fingerprint; los cambios posteriores son elegibles para autosave (`src/lib/versions/admin-state.ts`, `DocForm.svelte`, `GlobalView.svelte`, `test/astro/ssr/versions-admin-test.spec.ts`).
- [x] Los errores de validación de escrituras manuales se mapean a errores inline de campo además del feedback global (`src/lib/admin/field-form.ts`, `DocForm.svelte`, `GlobalView.svelte`, `test/astro/ssr/versions-admin-test.spec.ts`).
- [x] Listado de colecciones con Drafts muestra el snapshot activo también en SSR y recargas; Versions sin Drafts conserva el documento principal (`src/lib/collections.ts`, `src/pages/admin/c/[collection].astro`, `CollectionView.svelte`, `test/astro/ssr/ssr-check-collection-view.spec.ts`, `test/core/integration/versions-drafts-test.int.spec.ts`).
- [x] Revisiones autosave fuera de orden (multiwriter) cubiertas por la revisión monotónica (`100→200→150` en Local API y `200→100` por HTTP en `versions-rest.int.spec.ts`); relojes distintos entre pestañas no se prueban con harness browser (la semántica se resuelve en servidor por revisión). Uploads en draft siguen devolviendo 400 hasta fijar política de storage versionado (limitación documentada en `spec.md`).

## Fase 6 — Admin de versiones (V7–V8)

- [x] Añadir acción Versions con contador y gate `readVersions` en colección/global.
- [x] Refrescar el contador de versiones desde el total autorizado después de cada guardado en colección/global (`test/astro/ssr/versions-admin-test.spec.ts`).
- [x] Implementar tabla paginada por fecha, ID, badges combinables derivados del ciclo activo y atribución.
- [x] Implementar compare con selector “Comparing against” y restore.
- [x] Implementar comparador estructural TS con `Missing` y pruebas (`test/core/unit/versions-compare.unit.spec.ts`).
- [x] Añadir `diff-match-patch-es` y usar solo line mode (`src/lib/versions/line-diff.ts`).
- [x] Renderizar dos paneles sincronizados en Svelte; Astro hace el fetch/autorización SSR.
- [x] `Modified only` está marcado por defecto y proyecta paths estructuralmente con contexto.
- [x] Serialización determinista por claves de objetos; arrays se comparan como valores atómicos.
- [x] Contenido renderizado como texto escapado de Svelte; sin `innerHTML`/`{@html}`.
- [x] Metadata de envelope fuera del JSON comparado.
- [x] QA browser de a11y/teclado y paneles responsive; algoritmos de claves ausentes/`null`, arrays y filas DMP tienen unit tests. *Evidencia 2026-12-26 en Chrome real: variante `6ebcb6ae…` → `Versions 2` → listado con 2 filas y badges `Currently Published`/`Draft`; compare con `Compare versions`, `Comparing against`, `Currently viewing`, paneles JSON y `Restore this version`; `<summary>` abre/cierra con Enter (details open, opciones `aria-pressed`); viewport 640px cambia grid-areas a una columna (`compare-head`, `compare-json`, `current-head`, `current-json`) sin overflow (`scrollWidth=640`).*
- [x] Unit tests cubren equal/delete/insert, replacement, line ranges y `Modified only` (`test/core/unit/versions-line-diff.unit.spec.ts`).
- [x] Integrar la experiencia en colecciones y globals.
- [x] `Currently Published` y `Document status` se resuelven con el locale activo del cookie (`statusFromCookie`), tanto para la fila principal como para los snapshots de versión; aplica a listado/compare de colecciones y globals, trash, account y related-form (`test/astro/ssr/versions-admin-test.spec.ts`).

## Fase 7 — Programación y dependencias externas

- [x] Definir primero una spec/runtime de jobs con ejecución durable, reintentos y contexto de access: `../jobs-queue/` F1–F4 (CLI, `autoRun`, endpoint y Local API) cerradas 2026-12-11.
- [x] Implementar `schedulePublish` para publish/unpublish futuro y verificar su ejecución: `flexicms.jobs.schedulePublish()` encola con `waitUntil` el task interno `schedulePublish` (`packages/core/src/versions/scheduled-publish.ts`, resuelto por `packages/core/src/jobs/registry.ts`), que aplica `_status` con `overrideAccess: true` vía `req.flexicms`; UI en `DocForm`/`GlobalView` y endpoint `POST /api/flexicms-jobs/schedule-publish`. Evidencia: `test/versions/schedule-publish.int.spec.ts` (6 tests: futuro no recogido, ejecución al vencer, global, validaciones, access y slug reservado), `test/astro/ssr/schedule-publish-admin.spec.ts` y `test/jobs-queue/rest.int.spec.ts` (2 tests del endpoint).
- [x] `localizeStatus` retirado en F4 de `configuration/localization`: el `_status` se localiza automáticamente cuando hay `localization` + drafts + al menos un campo `localized` (sin opción ni flag).
- [x] GraphQL permanece diferido y fuera del alcance de esta spec.

## Fase 8 — Verificación y cierre

- [x] Suite adapter PostgreSQL real pasa (`pnpm test:versions:adapter`) y Mongo live ejecutada con `mongod` temporal (2026-12-26).
- [x] Local API/access/status cubiertos; HTTP específico de Versions y parity REST draft/autosave verificados (`test/rest-api/versions-rest.int.spec.ts`).
- [x] Tests verifican reuso dentro del ciclo, autosave nuevo después de publicar, stale revision, badges, publicación, restore e historial preservado (`versions-store-test.ts`, `versions-admin-test.ts`, `versions-api-test.ts`, `versions-drafts-test.ts`).
- [x] UI tiene SSR/security compilation checks y QA Admin en navegador (lista/diff/teclado/responsive) completada el 2026-12-26.
- [x] `pnpm test:versions`, `pnpm test:versions:adapter` (PostgreSQL), `pnpm typecheck`, `pnpm test:ssr` y `pnpm build` verdes.
- [x] `pnpm test` completa: suite en verde (66 archivos + 10 skipped; 355 tests + 45 skipped) desde 2026-12-02 tras la higiene de aserciones (admin-account, admin-dashboard-groups, richtext-field-check, trash) y la capability `versions` en MemoryDatabase.
- [x] Al cerrar cada fase actualizar `spec.md` DoD, `plan.md`, este checklist y `specs/README.md` en el mismo commit. *Evidencia: actualización 2026-12-26.*
