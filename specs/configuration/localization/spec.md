# Spec Localización de contenido — FlexiCMS

- **Referencia:** `specs/README.md`; documentación de referencia `docs/configuration/localization.mdx` (Payload como inspiración; su contrato se adopta aquí con las desviaciones explícitas de esta spec).
- **Ámbito:** localización de **contenido** (datos de documentos y globals) en toda la stack de FlexiCMS: config raíz, almacenamiento por campo `localized`, recuperación con `locale`/`fallbackLocale` en Local API y REST, selector de locales del Admin y localización del `status` de colecciones/globals con Drafts.
- **Última actualización:** 2026-12-27
- **Estado:** ✅ Completada (F1–F6). F1–F4: config (`localization`), persistencia `localized` y recuperación `locale`/`fallbackLocale` en Local API (L12) y REST (R17/R18), con `'all'`/`'*'` y error R7.4, y `_status` localizado automático con `publishAllLocales`/`unpublishAllLocales`. F5 (Admin): selector de locales en el header con popup `@floating-ui/dom` y `filterAvailableLocales` evaluado en servidor (R4/R8.1/R8.5), edición por locale en DocForm/GlobalView con aviso de cambios sin guardar (R8.2), indicador `— {locale}` en labels de campos `localized` (R8.6), RTL por locale (R8.3) y estado/acciones de publicación por locale con equivalentes all-locales (R8.4). Regresión corregida (2026-11-28): el guardado draft/autosave con `_status: 'draft'` ya no despublica el locale activo de la fila principal (V4.4) — la excepción «nunca publicado» se evalúa con `statusForLocale` (locale activo + fallback R3.2) en colecciones, `statusIntent` refinado en globals/update en bloque, el Admin compara huellas de autosave/persist por locale (sin autosaves espurios al cambiar de idioma, bootstrap SSR sin flash) y el unpublish por locale persiste sin modo draft (V4.10). Evidencia: 5.º test de `test/core/integration/localization-status.int.spec.ts` y aserciones nuevas en `test/astro/ssr/localization-admin.ssr.spec.ts`. Refinamiento R8.2/R8.4 (2026-11-28): el aviso de cambios sin guardar al cambiar de locale solo se muestra sin autosave operativo (con autosave el borrador pendiente queda en memoria y se autosava al volver), un autosave exitoso actualiza la línea base del locale (sin avisos en falso) y el select `_status` se re-sincroniza con el estado persistido al restaurar un borrador en memoria tras publish/unpublish all-locales. Evidencia del refinamiento: aserciones en `astro/ssr/localization-admin.ssr.spec.ts` y `astro/ssr/versions-admin-test.spec.ts`, y lectura `draft=all` tras publishAllLocales en `core/integration/localization-status.int.spec.ts`. Publish-all con contenido (2026-11-28): la acción all-locales del Admin promociona también el contenido del formulario de todos los locales (campos `localized` como mapas completos vía `locale=all`, R7.3, combinando estado persistido + borrador activo + borradores en memoria) y refresca las líneas base de todos los locales (`allLocalesBody`/`markAllLocalesSaved`); evidencia: test de promoción de contenido (colecciones y globals) en `core/integration/localization-status.int.spec.ts` y aserciones en `astro/ssr/localization-admin.ssr.spec.ts`. Suites: `core/unit/localization-config.unit.spec.ts`, `core/integration/localization-{persistence,status,postgres}.int.spec.ts`, `rest-api/localization-rest.int.spec.ts` y `astro/ssr/localization-admin.ssr.spec.ts`. Regresión corregida (2026-12-27): al cambiar de locale, los campos no localizados (p. ej. `body`) conservan su valor vivo del locale saliente en lugar de la copia obsoleta de `current` o del borrador en caché (`overlaySharedDraftFields` en `packages/core/src/admin/localized-draft.ts`), las líneas base de todos los locales se refrescan al guardar un campo compartido y una respuesta de guardado tardía no resetea el borrador de otro locale; `mergeLocalizedDoc` fusiona también los campos no localizados frescos. Evidencia: `test/core/unit/localized-draft.unit.spec.ts` y aserciones en `test/astro/ssr/localization-admin.ssr.spec.ts`.
- **Depende de:** `FlexiCmsConfig`/`defineConfig()` en `@flexicms/core`, capa de operaciones de `@flexicms/core`, rutas REST y Admin de `@flexicms/astro`, suite Vitest existente.

## Desviaciones deliberadas frente a la doc de Payload

1. **Sin GraphQL.** Todo lo relativo a la API GraphQL (args `locale`/`fallbackLocale` en queries/mutations, formato de enums, playground) queda fuera de alcance, alineado con el resto de specs de FlexiCMS.

Todo lo demás — opciones de config, objeto locale, `fallback`, `filterAvailableLocales`, `localized` por campo, localización automática del `_status` (R6) y semántica de `locale`/`fallbackLocale` en recuperación — es idéntico a la versión vigente de la doc (`docs/configuration/localization.mdx`, sección *Status Localization*), adaptando `buildConfig` → `defineConfig` y `payload.*` → `flexicms.*`. FlexiCMS no replica la opción `localizeStatus` ni el flag `experimental.*` de versiones anteriores de la doc de Payload: el comportamiento vigente es automático y no requiere configuración.

## Requisitos

### R1 — Alcance y separación

- **R1.1** La localización de contenido traduce **datos** de documentos/globals. Es independiente del i18n de la interfaz Admin (`specs/i18n/`): la selección de idioma de interfaz no selecciona el locale de contenido y viceversa.
- **R1.2** Se configura con la clave `localization` en `flexicms.config.ts` vía `defineConfig()`:

```ts
import { defineConfig } from 'flexicms'

export default defineConfig({
  // ...
  localization: {
    // ...
  },
})
```

- **R1.3** Sin `localization` en la config, FlexiCMS se comporta exactamente como hoy: ningún campo guarda objetos por locale y `locale`/`fallbackLocale` no son opciones válidas.
- **R1.4** No hay límite en el número de locales.

### R2 — Opciones de config

`localization` acepta las siguientes opciones, idénticas a la doc de Payload:

| Opción | Descripción |
| --- | --- |
| **`locales`** | Requerido. Array de códigos de idioma (strings) y/o objetos locale (R3). |
| **`defaultLocale`** | Requerido. String que debe coincidir con uno de los códigos de `locales`. Si una petición no especifica locale, los documentos se devuelven en este locale. |
| **`fallback`** | Boolean. `true` por defecto. Si se pide un locale y un campo no tiene valor para ese locale, se devuelve el valor del locale fallback (configurado por locale o resuelto por defecto). Si es `false`, el valor no se rellena salvo fallback explícito en la petición. |
| **`filterAvailableLocales`** | Función `({ req, locales }) => Promise<Locale[]> | Locale[]` llamada en servidor con el array de locales y el `req`; devuelve los locales a mostrar en el selector del Admin (R5). |

- **R2.1** La validación de config rechaza: `locales` vacío, `defaultLocale` que no coincida con ningún código, códigos duplicados, y un `fallbackLocale` de objeto locale que no referencie un código existente. El error identifica la opción y el locale problemático.
- **R2.2** Los códigos no siguen un formato impuesto; patrones comunes son ISO 639-1 (`en`) o ISO 639 + ISO 3166‑1 (`en-US`, `es-MX`). El código es un identificador opaco para FlexiCMS.

### R3 — Objeto locale

- **R3.1** Cada entrada de `locales` puede ser un string (equivalente a `{ code }`) o un objeto con:

| Opción | Descripción |
| --- | --- |
| **`code`** \* | Requerido. Código único que identifica el idioma en las APIs (`locale` y `fallbackLocale`). |
| **`label`** | String para el selector del Admin, u objeto claveado por idiomas de i18n (misma forma `ConfiguredLabel` que usan colecciones/campos). |
| **`rtl`** | Boolean. Cuando es `true`, los input fields del Admin usan alineación RTL para ese locale. |
| **`fallbackLocale`** | Código al que recurre este idioma cuando faltan valores. Un locale o un array de locales. |

- **R3.2** El orden de resolución de fallback para un campo/valor es: `fallbackLocale` explícito de la petición → `fallbackLocale` del locale solicitado (en orden si es array) → `defaultLocale` → valor tal cual (o ausente si `fallback: false` y sin fallback explícito).
- **R3.3** `label` resuelto por defecto al propio `code` si no se declara.

### R4 — `filterAvailableLocales`

- **R4.1** Se llama en servidor con `({ req, locales })` y su resultado determina los locales visibles en el selector del Admin (localizer). El cálculo NO se repite en cada navegación; se recomienda refresh al cambiar los valores que lo afectan.
- **R4.2** Permite escenarios por usuario o multi-tenant usando `req` (headers, cookies, `req.flexicms.findByID(...)`, `req.user`).
- **R4.3** Si no se configura, el selector muestra todos los `locales`. Los valores devueltos deben ser locales existentes; los ajenos se ignoran.

### R5 — Localización por campo

- **R5.1** La localización opera a nivel de **campo**, no de documento. Además de `localization` en la config raíz, cada campo a localizar se declara con `localized: true`:

```js
{
  name: 'title',
  type: 'text',
  localized: true,
}
```

- **R5.2** Todo tipo de campo con `name` soporta `localized`, incluidos los complejos (`array`, `blocks`, `group`).
- **R5.3** Un campo `localized` se persiste como objeto claveado por locale (`{ en: '...', es: '...' }`) en lugar de valor simple, en todos los adapters soportados.
- **R5.4** Localizar un tipo con campos anidados crea automáticamente "sets" localizados de todos sus campos contenidos: un `blocks` localizado en el nivel superior localiza el layout completo; alternativamente se localizan solo campos internos concretos.
- **R5.5** Al convertir un campo existente hacia/desde `localized: true` la estructura de datos cambia y los datos previos de ese campo se pierden (p. ej. `text` → objeto por locale). La **protección efectiva** contra esa pérdida la proporciona la capa de migraciones: el warning de data-loss de `specs/database/migrations/` (R4) detecta el cambio destructivo, cuenta las filas afectadas y exige confirmación (`y/N` o `--accept-data-loss` en CI) antes de aplicarlo, tanto en `migrate:create`/apply como en push. Esta spec solo documenta la advertencia.
- **R5.6** Los campos default (`id`, timestamps) y los metadatos de sistema no son localizables.

### R6 — Localización del `_status` (Drafts)

- **R6.1 — Automática.** Cuando la localización está habilitada (`localization` en la config raíz), una colección o global tiene drafts habilitados y contiene **al menos un campo `localized`**, FlexiCMS localiza automáticamente el `_status`. No hay opción de config ni flag: `localizeStatus` no existe en FlexiCMS.
- **R6.2** Con el `_status` localizado, se guarda y devuelve como objeto claveado por locale:

```ts
status: {
  en: 'published',
  es: 'draft',
  de: 'published',
}
```

- **R6.3** Si no hay `localization` configurada, o la colección/global no tiene ningún campo `localized`, el `_status` permanece un string único (`'draft'` o `'published'`) que representa el estado del documento a través de todos los locales (comportamiento actual).
- **R6.4 — Publish/unpublish por locale.** Con el `_status` localizado, publicar y despublicar quedan acotados a un único locale por defecto. El locale afectado es el proporcionado a la operación (parámetro `locale`, o el locale de la petición); los demás locales no se tocan:

```js
// Publica SOLO el status de es; en, de, etc. quedan igual
await flexicms.update({
  collection: 'posts',
  overrideAccess: true,
  id,
  locale: 'es',
  data: { _status: 'published' },
})
```

- **R6.5 — Todos los locales a la vez.** Para publicar/despublicar todos los locales en una sola operación se usan `publishAllLocales` y `unpublishAllLocales`. Fijan el status de todos los locales a los que el usuario tiene acceso, con independencia del locale activo:

```js
// Publica todos los locales
await flexicms.update({
  collection: 'posts',
  overrideAccess: true,
  id,
  publishAllLocales: true,
  data: { _status: 'published' },
})

// Despublica todos los locales
await flexicms.update({
  collection: 'posts',
  overrideAccess: true,
  id,
  unpublishAllLocales: true,
  data: { _status: 'draft' },
})
```

- **R6.6** Pasar `locale: 'all'` junto con `_status: 'published'` también publica todos los locales y es equivalente a `publishAllLocales: true`.
- **R6.7** Con el `_status` no localizado (sin `localization` o sin campos `localized`), publicar y despublicar siempre aplican al documento completo, y `publishAllLocales`/`unpublishAllLocales` no tienen efecto.
- **R6.8** Los mismos parámetros están disponibles en `flexicms.updateGlobal()` para globals, y en las APIs Local y REST (opciones en el body/params de la operación).
- **R6.9** El Admin muestra siempre el `status` del locale seleccionado y las acciones de publicación/despublicación del formulario operan por defecto sobre ese locale; el ciclo drafts/versions opera por locale y los snapshots de versión preservan el objeto de status por locale completo.

### R7 — Recuperación de documentos localizados

- **R7.1** Local API: todas las operaciones de lectura/escritura aceptan `locale` y `fallbackLocale` en `options`. `locale` acepta cualquier locale válido; `fallbackLocale` acepta un locale, un array de locales, y `'null'`, `'false'`, `false` o `'none'` para deshabilitar el fallback:

```js
const posts = await flexicms.find({
  collection: 'posts',
  locale: 'es',
  fallbackLocale: false,
})
```

- **R7.2** REST: `?locale=` y `?fallback-locale=` como query params de URL en todos los endpoints de colecciones, globals y versions. `fallback-locale` acepta un locale válido o `'null'`, `'false'` o `'none'` para deshabilitarlo:

```
fetch('https://localhost:3000/api/pages?locale=es&fallback-locale=none');
```

- **R7.3** REST y Local API devuelven **todos** los datos de localización en una sola petición pasando `'all'` o `'*'` como `locale`: los valores llegan como objetos completos claveados por locale en lugar del valor traducido único.
- **R7.4** Sin `localization` en la config, pasar `locale`/`fallbackLocale` es un error de validación de opciones (no se ignora en silencio).
- **R7.5** Las escrituras (`create`/`update`/globals) con `locale` persisten los valores de los campos `localized` solo en ese locale, preservando los demás.

### R8 — Admin

- **R8.1** El Admin expone un selector de locales (localizer) visible cuando `localization` está configurado; su contenido proviene de `filterAvailableLocales` o de todos los `locales`. **Posición:** vive en el header del Admin — `packages/astro/src/layouts/AdminLayout.astro`, dentro de `.admin-header`, a la derecha, entre `<HeaderActionsWrapper />` y el bloque `.admin-header-user` (inmediatamente a la izquierda del avatar de cuenta). Sin `localization` en la config no se renderiza (R1.3).
- **R8.2** Los formularios de colección y global editan los campos `localized` del locale activo; cambiar de locale cambia los valores mostrados sin perder lo no guardado del locale anterior (comportamiento igual a Payload: aviso si hay cambios sin guardar).
- **R8.3** `rtl: true` en un locale activo aplica alineación/dirección RTL en los inputs del Admin durante la edición de ese locale.
- **R8.4** Con el `_status` localizado (R6), el indicador de estado del formulario refleja el `status` del locale seleccionado y las acciones de publicación/despublicación operan por defecto sobre ese locale; publicar/despublicar todos los locales queda disponible como acción equivalente a `publishAllLocales`/`unpublishAllLocales`. Esa acción promociona además el contenido del formulario de todos los locales — campos `localized` como mapas completos con `locale: 'all'` (R7.3) — de modo que la fila principal publica los valores editados de cada locale y no solo el `_status`.
- **R8.5** El selector despliega sus locales como popup posicionado con `@floating-ui/dom` (`autoUpdate` + `computePosition` con `flip`/`offset`/`shift`), siguiendo el patrón existente de `SettingsMenu.svelte`/`PerPageSelect.svelte`. Muestra el `label` resuelto de cada locale (R3.3) y marca el activo.
- **R8.6** En los formularios, el `<label class="field-label">` de cada campo `localized: true` muestra el **locale que se está editando**, inmediatamente después del marcador de requerido, con el markup `<span class="localized">— {locale}</span>` — p. ej. `Title* — es`. Se renderiza en `FieldWrapper.svelte` (ambas variantes inline/block) solo cuando `localization` está configurada y el campo es `localized`; los campos no localizados no llevan indicador.

## Definition of Done

- [x] Config `localization` (`locales` string/objeto, `defaultLocale`, `fallback`, `filterAvailableLocales`) tipada, validada y documentada en `defineConfig()`; errores de config con mensaje claro. Evidencia: `packages/core/src/flexi/types.ts` (`LocalizationConfig`/`LocaleConfig` con JSDoc), `validateLocalization` en `config-helpers.ts`, resolvers en `packages/core/src/localization/resolve.ts`; `test/core/unit/localization-config.unit.spec.ts` (16 tests en verde, 2026-11-27).
- [x] `localized: true` persiste y lee valores por locale en todos los tipos con `name` (incluidos `array`/`blocks`/`group`) en PostgreSQL y MongoDB. Evidencia: `packages/core/src/localization/fields.ts` + cableado en la capa de operaciones; `test/core/integration/localization-persistence.int.spec.ts` (adapter-agnóstico) y `test/core/integration/localization-postgres.int.spec.ts` (PostgreSQL live, columnas JSONB, 2026-11-27). MongoDB: el adapter es schemaless y la misma capa de operaciones lo cubre; el caso live queda condicional a `MONGO_URI`, igual que el resto de suites live del repo.
- [x] `locale`/`fallbackLocale` operativos en Local API (L12) y REST (`?locale=`/`?fallback-locale=`, R17/R18), incluido `'all'`/`'*'` y la semántica completa de `fallback`/`fallbackLocale` (R2, R3.2). Evidencia: `packages/core/src/localization/{resolve,rest}.ts`, opciones en `packages/core/src/local-api/types.ts` y rutas `packages/astro/src/pages/api/**`; `test/core/integration/localization-persistence.int.spec.ts`, `test/rest-api/localization-rest.int.spec.ts` y `test/core/unit/localization-config.unit.spec.ts` (2026-11-27, en verde); specs `local-api` (L12) y `rest-api` (R17/R18) actualizadas en el mismo commit.
- [x] `_status` localizado automáticamente cuando hay `localization` + drafts + al menos un campo `localized` (sin opción ni flag de config): `status` objeto por locale, publish/unpublish acotados al locale de la operación por defecto, `publishAllLocales`/`unpublishAllLocales` y `locale: 'all'` + `_status` equivalentes, disponible en Local API, REST y globals; string único cuando no se localiza. Evidencia: `packages/core/src/versions/status.ts` (`isStatusLocalized`/`statusForLocale`/`injectDraftStatusField`), `applyStatusAllLocales` y `statusIntent` en `packages/core/src/local-api/operations.ts` (update/updateGlobal), `injectDraftStatusField` en `packages/core/src/versions/operations.ts` (snapshots presentados al locale pedido), REST en `packages/astro/src/pages/api/[col]/[id].ts` y `globals/[global].ts`; `test/core/integration/localization-status.int.spec.ts` (4 tests en verde, 2026-11-27, junto a `versions-drafts-test`/`versions-store-test`). Regresión cubierta (2026-11-28): el guardado draft/autosave con `_status: 'draft'` no despublica el locale activo de la fila principal (V4.4; excepción «nunca publicado» evaluada con `statusForLocale`, `statusIntent` refinado en globals y update en bloque) y el unpublish por locale persiste sin modo draft (V4.10); 5.º test de la misma suite.
- [x] Admin con estado y acciones de publicación por locale para el `_status` localizado (R8.4; parte de F5). Evidencia: `effectiveStatus`/`localizedStatus` en `DocForm.svelte` y `GlobalView.svelte` (estado visible = locale activo; publish/unpublish por defecto sobre ese locale vía `?locale=`), `saveStatusAllLocales` con `?publish-all-locales=true`/`?unpublish-all-locales=true` en ambos formularios; aserciones en `test/astro/ssr/localization-admin.ssr.spec.ts` (2026-11-27, 12 tests en verde). Huellas de autosave/persist por locale y huella de cambios sin guardar basada en contenido (sin `_status`) añadidas el 2026-11-28: cambiar de idioma sin editar no dispara autosaves espurios ni despublica, y una respuesta tardía no contamina el estado de otro locale (aserciones en la misma suite). Refinamiento del mismo día: el confirm solo aparece sin autosave operativo, la línea base se actualiza tras un autosave exitoso (sin avisos en falso) y el `_status` del select se re-sincroniza con el estado persistido al restaurar un borrador en memoria tras publish/unpublish all-locales (aserciones en la misma suite y en `versions-admin-test.spec.ts`). Publish-all con contenido (2026-11-28): `allLocalesBody` escribe los campos `localized` como mapas completos con `?locale=all` (estado persistido + borrador activo + stashes) y `markAllLocalesSaved` refresca las líneas base de todos los locales; test de promoción de contenido (colecciones y globals) en `core/integration/localization-status.int.spec.ts`.
- [x] `filterAvailableLocales` filtrando el selector del Admin en servidor. Evidencia: `availableAdminLocales` (`packages/core/src/localization/resolve.ts`, R4.3 ignora códigos ajenos y cae a todos los locales con error/vacío) llamada desde `getAdminLocaleClientConfig` (`packages/astro/src/localization.ts`) en `AdminLayout.astro` y páginas de form; aserciones de filtrado/fallback/instanceId en `localization-admin.ssr.spec.ts`.
- [x] Selector de locales en el header del Admin (entre `HeaderActionsWrapper` y `.admin-header-user`) con popup `@floating-ui/dom`, e indicador del locale activo en los labels de campos `localized` (`<span class="localized">— {locale}</span>`, R8.1/R8.5/R8.6). Evidencia: `packages/astro/src/components/admin/LocaleSelector.svelte` (patrón `PerPageSelect`: `autoUpdate`+`computePosition`+`flip`/`offset`/`shift`, marca el activo, labels resueltos), `localized` en `FormFieldMeta` (`packages/core/src/admin/form-meta.ts`), `<span class="localized">` en ambas variantes de `FieldWrapper.svelte` con `localized={field.localized === true}` desde `FieldRenderer.svelte`; persistencia en cookie `LOCALE_KEY` (`packages/core/src/preferences.ts`, validada en `pages/api/admin/preferences.ts`) y puente por-isla `packages/astro/src/svelte-locale.svelte.ts` (evento + instanceId, espejo del i18n de interfaz; R1.1 cookie distinta de `LANGUAGE_KEY`); aserciones de posición/popup/persistencia en `localization-admin.ssr.spec.ts`.
- [x] RTL en inputs del Admin para locales `rtl`. Evidencia: `dir={activeRtl ? 'rtl' : undefined}` en el `<form>` de `DocForm.svelte`/`GlobalView.svelte` (`rtl` propagado en `AdminLocaleOption`); aserción en `localization-admin.ssr.spec.ts`.
- [x] Suites de tests en `test/` (unit/int/ssr) cubriendo config, almacenamiento, fallbacks, recuperación REST/Local, localizeStatus y Admin; `pnpm typecheck` y `pnpm build` del template pasan. Evidencia: `test/core/unit/localization-config.unit.spec.ts`, `test/core/integration/localization-{persistence,postgres,status}.int.spec.ts`, `test/rest-api/localization-rest.int.spec.ts`, `test/astro/ssr/localization-admin.ssr.spec.ts` (todas en verde, 2026-11-27, junto a `versions-admin-test`, `docform`, `global-view`, `admin-i18n-ssr` y `ssr-check-breadcrumb`); typecheck de `@flexicms/core`/`@flexicms/astro` en verde y `pnpm build` (template raíz) en verde; el `tsc` raíz arrastra errores preexistentes ajenos a esta spec (templates de `create-flexicms-app/dist` y specs de fases anteriores).
- [x] GraphQL permanece fuera de scope (desviación 1) y no existe opción `localizeStatus` ni flag `experimental.*`: la localización del `_status` es automática según R6. Evidencia: la opción ya no existe en `packages/core/src/versions/config.ts`; `test/versions/versions-config-test.int.spec.ts` la rechaza como opción inválida; `specs/versions/` (V1.6) marcada como sustituida por esta spec en el mismo commit.
