# Plan Localización de contenido — FlexiCMS

Análisis de brechas frente al contrato de `spec.md` y enfoque propuesto.

- **Última actualización:** 2026-11-27
- **Estado:** ✅ Completada. Fases 1–6 implementadas: F1–F4 (tipos/validación/resolvers, persistencia `localized`, `locale`/`fallbackLocale` en Local API L12 y REST R17/R18, `_status` localizado automático) y F5–F6 (Admin con selector de locales en el header, `filterAvailableLocales` en servidor, edición por locale con aviso de cambios sin guardar, indicador `— {locale}` en labels, RTL y publicación por locale/all-locales; verificación con suites en verde, typecheck core/astro y build del template).

## Estado actual (brechas)

Hoy FlexiCMS no tiene localización de contenido:

- `FlexiCmsConfig` (`packages/core/src/flexi/types.ts`) no declara `localization`; `defineConfig()` la ignora.
- Ningún campo soporta `localized`; el almacenamiento (`packages/core/src/lib/**`, adapters) persiste valores simples.
- Local API L12 (`locale`/`fallbackLocale`) y REST R17/R18 (`?locale=`/`?fallback-locale=`) están pendientes y citados como dependencia de i18n en `specs/local-api/` y `specs/rest-api/`.
- `versions.drafts.localizeStatus` está **tipado** (`src/lib/versions/config.ts`) pero sin comportamiento; esa opción hereda de la doc antigua de Payload (flag experimental) y **queda sustituida** por el modelo automático de la doc vigente: localización del `_status` cuando hay `localization` + drafts + al menos un campo `localized`, con `publishAllLocales`/`unpublishAllLocales` y `locale: 'all'` equivalentes.
- `specs/i18n/` cubre solo la interfaz Admin (labels, catálogo `en`/`es`/`ca`/`fr`) y no el locale de contenido; los labels `ConfiguredLabel` y el selector de idioma de interfaz ya existen y se reutilizan para `locale.label`.
- El Admin no tiene selector de locales ni alineación RTL por locale.

## Desviaciones frente a la doc de referencia

1. GraphQL fuera de scope (decisión transversal del monorepo).

La versión vigente de la doc (*Status Localization*) ya no define la opción `localizeStatus` ni flag experimental: el `_status` se localiza de forma automática (config `localization` + drafts + al menos un campo `localized`). Esta spec adopta ese modelo y **sustituye** la opción `versions.drafts.localizeStatus` tipada hoy en `src/lib/versions/config.ts` y descrita en `specs/versions/` (V1.6, marcada beta): esa opción debe eliminarse al implementar esta spec y `specs/versions/` debe actualizarse en el mismo commit.

## Enfoque propuesto

1. **Fase 1 — Tipos y validación (Core):** `LocalizationConfig`, `LocaleConfig` (string u objeto `{ code, label?, rtl?, fallbackLocale? }`), validación de `defaultLocale`/duplicados/`fallbackLocale` en config-helpers; resolvers compartidos de locale solicitado, fallback chain (R3.2) y `'all'`/`'*'` en un módulo `packages/core/src/lib/localization/*` usable por operaciones, REST y Admin.
2. **Fase 2 — Almacenamiento `localized`:** soporte de `localized` en la capa de operaciones y adapters: escrituras por locale sin pisar los demás, lecturas con fallback y devolución de objeto completo con `locale: 'all'`. La advertencia de pérdida de datos al convertir un campo existente (R5.5) no es tarea de esta spec: la cubre el warning de data-loss de `database/migrations/` (R4), que trata la conversión `localized` como caso nominal.
3. **Fase 3 — Recuperación (APIs):** opciones `locale`/`fallbackLocale` en Local API (cierra L12) y query params en REST (cierra R17/R18), incluidas versions/globals y `fallback-locale=none|false|null`; error explícito si se pasan sin `localization` (R7.4).
4. **Fase 4 — `_status` localizado automático:** localización del `_status` cuando `localization` + drafts + al menos un campo `localized`; `status` objeto por locale (string único en caso contrario); publish/unpublish acotados al locale de la operación por defecto; `publishAllLocales`/`unpublishAllLocales` y `locale: 'all'` + `_status` publicando/despublicando todos los locales con acceso; mismos parámetros en globals y REST; snapshots de versión que preserven el objeto de status por locale. Incluye eliminar la opción `versions.drafts.localizeStatus` y actualizar `specs/versions/` (V1.6).
5. **Fase 5 — Admin:** selector de locales SSR-first con `filterAvailableLocales` (server-side), anclado en `.admin-header` entre `HeaderActionsWrapper` y `.admin-header-user` con popup `@floating-ui/dom`; edición por locale en `DocForm`/globals (swap client-side con bootstrap `locale: 'all'`); indicador del locale activo en labels de campos `localized` (`FieldWrapper.svelte`); RTL por locale y estado/acciones de publicación por locale del `_status` localizado, con acción equivalente a `publishAllLocales`/`unpublishAllLocales`.
6. **Fase 6 — Verificación:** suites `test/core/unit` (config/validación), `test/core/integration` (persistencia y fallbacks PG; casos Mongo condicionales), `test/astro/ssr` (selector, RTL, `_status` por locale en Admin), `pnpm typecheck`, `pnpm build` del template; cierre de DoD y actualización de `specs/README.md`, `local-api` L12, `rest-api` R17/R18 y `versions` (retirada de la opción `localizeStatus`).

## Decisiones y riesgos

- El locale de contenido y el idioma de interfaz (`specs/i18n/`) permanecen independientes; comparten la forma `ConfiguredLabel` pero no estado.
- El fallback chain (R3.2) debe resolverse una sola vez por petición y reutilizarse en lectura y escritura para evitar divergencia REST/Local.
- `localized` cambia el shape de datos: no se provee migración automática en esta spec (igual que Payload); el cambio se documenta como pérdida de datos.
- `localizeStatus` interactúa con versions/snapshots: el snapshot debe preservar el objeto de status por locale completo, no solo el locale activo.
- `_status` localizado es automático (R6): la condición "al menos un campo `localized`" debe evaluarse por colección/global al registrar la config y reflejarse en el shape de `status`; añadir o quitar campos `localized` cambia el shape del `_status`.
- El scope por defecto de publish/unpublish es el locale de la operación; los helpers all-locales (`publishAllLocales`/`unpublishAllLocales`/`locale: 'all'`) deben respetar el access del usuario por locale.
- `filterAvailableLocales` se evalúa en servidor en la carga del Admin, no en cada navegación; se documenta la necesidad de refresh manual cuando cambian sus inputs.
- **UI del selector (acordado 2026-11-27, R8.1/R8.5/R8.6):** posición en `.admin-header` entre `HeaderActionsWrapper` y `.admin-header-user` (izquierda del avatar); popup con `@floating-ui/dom`; indicador del locale activo en labels de campos `localized` como `<span class="localized">— {locale}</span>` tras `fw-required` en `FieldWrapper.svelte`, estilo Payload.
- **Persistencia del locale activo:** cookie propia (p. ej. `LOCALE_KEY`, distinta de `LANGUAGE_KEY` del i18n de interfaz — R1.1) para el bootstrap SSR; `?locale=` deep-linked estilo Payload queda como refinamiento posterior, fuera del alcance inicial.
- **Cambio de locale en el formulario:** swap client-side — `DocForm` bootstrapea con los datos de todos los locales (`locale: 'all'`, R7.3), conserva en memoria lo no guardado del locale anterior con su aviso (R8.2) y no recarga; el selector (isla del header) comunica el cambio a la isla del formulario vía el contexto por isla existente.
- **Visibilidad del selector:** se renderiza siempre que `localization` está configurada (independiente de `currentUser`); `filterAvailableLocales` recorta por req/usuario (R4).
- **Límite conocido de F5 (2026-11-27):** la edición por locale del Admin resuelve los campos `localized` a nivel de campo contenedor (incluidos `array`/`group`/`blocks` localizados completos, R5.4 primer caso). El caso alternativo —solo un subcampo interno `localized` dentro de un contenedor NO localizado— persiste y lee correctamente por la capa de F2/F3, pero el formulario muestra el mapa crudo en la fila; queda como refinamiento posterior (pick recursivo en `formatDraft`/serialización por fila), junto con el deep-link `?locale=`.
- **R5.5 reforzada (2026-11-27):** el warning de data-loss al activar `localized: true` sobre un campo con datos ya no requiere correr `migrate:create` para verse: el push de dev lo detecta y prompt-ea **al guardar la config** (parity con `pushDevSchema` de Payload; ver `specs/database/migrations/` R4.4/R4.5). Al aceptar, la columna se convierte y la localización queda operativa; al declinar, la columna se retiene con log alto.
