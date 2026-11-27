# Tasks Localización de contenido — FlexiCMS

Checklist de ejecución. Ver `plan.md` para el enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-11-27
- **Estado:** 🚧 En curso. Fases 1–3 implementadas (tipos/validación/resolvers, persistencia `localized` y recuperación `locale`/`fallbackLocale` en Local API y REST, cierra `local-api` L12 y `rest-api` R17/R18); Fases 4–6 pendientes.

## Fase 1 — Tipos y validación (R1, R2, R3)

- [x] Tipar `LocalizationConfig` (`locales` string|objeto, `defaultLocale`, `fallback`, `filterAvailableLocales`) y `LocaleConfig` (`code`, `label`, `rtl`, `fallbackLocale`) en `@flexicms/core`. Evidencia: `packages/core/src/flexi/types.ts` + export en `flexi/index.ts`.
- [x] Validar en config-helpers: `locales` no vacío, `defaultLocale` existente, códigos únicos, `fallbackLocale` de cada locale existente. Evidencia: `validateLocalization` en `packages/core/src/flexi/config-helpers.ts`; `localized` en ui/join/tabs/row/collapsible y group sin name rechazado, igual que `localized` sin `localization` raíz (R1.3).
- [x] Resolvers compartidos: locale solicitado, cadena de fallback (R3.2), `'all'`/`'*'`, `fallback: false`. Evidencia: `packages/core/src/localization/resolve.ts` (`resolveLocaleContext`/`resolveLocalizedValue`); `postgresColumnType` mapea `localized` → JSONB (`packages/db/src/postgres.ts`).
- [x] Tests unitarios de config válida/inválida y resolución de fallback chain. Evidencia: `test/core/unit/localization-config.unit.spec.ts` (16 tests, `pnpm --filter flexicms-test-suite exec vitest run core/unit/localization-config.unit.spec.ts`).

## Fase 2 — Persistencia `localized` (R5)

- [x] Soportar `localized: true` en la capa de operaciones para todos los tipos con `name`, incluidos `array`/`blocks`/`group` (sets localizados completos). Evidencia: `packages/core/src/localization/fields.ts` (`mergeLocalizedWrite`/`resolveLocalizedDoc`, R5.4 con walkers recursivos y subcampos por fila); cableado en `packages/core/src/local-api/operations.ts` (create/update por id y por where/delete/duplicate/globals) y `packages/core/src/versions/operations.ts` (snapshots presentados al locale pedido); casting locale-aware en `packages/core/src/casting.ts` y `normalizeArrayFieldValues` consciente de mapas por locale.
- [x] Escrituras por locale sin sobrescribir los demás locales; lectura con fallback y objeto completo con `locale: 'all'`. Evidencia: `test/core/integration/localization-persistence.int.spec.ts` (merge por locale, fallback declarado/explícito/deshabilitado, `'all'`/`'*'`, escritura de mapa completo, duplicate y restore de versión).
- [x] PostgreSQL y (condicional) MongoDB: mismo round-trip. Evidencia: PostgreSQL live verificado con columnas JSONB y round-trip por locale (`test/core/integration/localization-postgres.int.spec.ts`, ejecutado con `DATABASE_URL`); la suite de persistencia corre sobre la capa adapter-agnóstica; el caso MongoDB live queda condicional a `MONGO_URI` (mismo patrón `skipIf` que `versions/versions-adapter.int.spec.ts`).
- [x] Advertencia al convertir campos existentes a/desde `localized`: cubierta por el warning de data-loss de `database/migrations/` (R4, caso nominal), no tarea propia de esta spec. Evidencia: el diff de esquema clasifica el cambio de tipo (`packages/db/src/schema-diff.ts`, `typeChange` con reason `localized ↔ simple`).
- [x] Tests de integración de persistencia y round-trip por locale. Evidencia: `pnpm --filter flexicms-test-suite exec vitest run core/integration/localization-persistence.int.spec.ts core/integration/localization-postgres.int.spec.ts` (2 + 1 tests en verde, 2026-11-27).

## Fase 3 — Recuperación en APIs (R7)

- [x] Opciones `locale`/`fallbackLocale` en Local API (cierra `local-api` L12), incluidas versions/globals y formas `'null'`/`'false'`/`false`/`'none'`/array. Evidencia: `LocalizationOperationOptions` en `packages/core/src/local-api/types.ts` (find/findByID/count/findDistinct/create/update/delete/restore/duplicate/globals/versiones); resolución única en `resolveLocaleContext`; versiones presentadas al locale pedido (`packages/core/src/versions/operations.ts`).
- [x] Query params `?locale=` y `?fallback-locale=` en REST (cierra `rest-api` R17/R18) en colecciones, globals y versions. Evidencia: `packages/core/src/localization/rest.ts` (`localeParamsFromSearchParams`) aplicado en `packages/astro/src/pages/api/[col].ts`, `[col]/[id].ts`, `[col]/count.ts`, `[col]/versions.ts`, `[col]/versions/[id].ts`, `[col]/[id]/duplicate.ts`, `globals/[global].ts`, `globals/[global]/versions.ts` y `globals/[global]/versions/[id].ts` (incluido el method override GET).
- [x] Error explícito al pasar locale sin `localization` configurada (R7.4). Evidencia: `resolveLocaleContext` lanza `APIError` 400 (única fuente para Local y REST); aserción en `test/rest-api/localization-rest.int.spec.ts`.
- [x] `locale: 'all'`/`'*'` en REST y Local API. Evidencia: `returnAllLocales` en la resolución; aserciones con `'all'`/`'*'` en ambas suites.
- [x] Tests HTTP y de Local API. Evidencia: `test/rest-api/localization-rest.int.spec.ts` (handlers REST con config inyectada, 400/`fallback-locale=none`/versions incluidos) y `test/core/integration/localization-persistence.int.spec.ts` (Local API). `pnpm --filter flexicms-test-suite exec vitest run rest-api/localization-rest.int.spec.ts core/integration/localization-persistence.int.spec.ts` (2026-11-27, en verde).

## Fase 4 — `_status` localizado automático (R6)

- [ ] Detectar automáticamente cuándo localizar el `_status`: `localization` + drafts + al menos un campo `localized`; sin opción de config (eliminar `versions.drafts.localizeStatus` tipada y actualizar `specs/versions/` V1.6 en el mismo commit).
- [ ] `status` persistido y devuelto como objeto por locale; string único (`'draft'`/`'published'`) cuando no se localiza (default actual).
- [ ] Publish/unpublish acotados por defecto al locale de la operación (`locale` o locale de la petición), sin tocar los demás locales.
- [ ] `publishAllLocales`/`unpublishAllLocales` en `update`/`updateGlobal` (Local API y REST): fijan el status de todos los locales con acceso del usuario, con independencia del locale activo; sin efecto cuando el `_status` no está localizado.
- [ ] `locale: 'all'` + `_status: 'published'`/`'draft'` equivalente a publicar/despublicar todos los locales.
- [ ] Snapshots de versión que preserven el objeto de status por locale completo.
- [ ] Tests de integración del ciclo por locale y de las variantes all-locales (versions/drafts).

## Fase 5 — Admin (R8, R4)

- [ ] Selector de locales SSR-first con `filterAvailableLocales` evaluado en servidor, anclado en `.admin-header` (`packages/astro/src/layouts/AdminLayout.astro`) entre `<HeaderActionsWrapper />` y el bloque `.admin-header-user`, con popup `@floating-ui/dom` (patrón de `SettingsMenu.svelte`/`PerPageSelect.svelte`).
- [ ] Edición por locale en `DocForm`/globals con aviso de cambios sin guardar al cambiar de locale.
- [ ] Indicador del locale activo en los labels de campos `localized`: `<span class="localized">— {locale}</span>` tras el marcador de requerido en `FieldWrapper.svelte` (variantes inline/block); sin indicador en campos no localizados.
- [ ] Alineación RTL en inputs para locales `rtl`.
- [ ] Estado y acciones de publicación por locale con el `_status` localizado, incluida la acción equivalente a `publishAllLocales`/`unpublishAllLocales`.
- [ ] Tests SSR del selector (posición en el header y popup), edición por locale, indicador en labels y estado por locale.

## Fase 6 — Verificación y cierre

- [ ] `pnpm typecheck` (core/astro/template), `pnpm build` del template y suites específicas en verde.
- [ ] Cerrar dependencias citadas: `local-api` L12, `rest-api` R17/R18, `localized` en `fields/common` y el `_status` localizado automático de `versions` (retirando su opción `localizeStatus`).
- [ ] Marcar el DoD de `spec.md` según evidencia y actualizar `plan.md`, `tasks.md`, `specs/README.md` y las specs desbloqueadas en el mismo commit.
