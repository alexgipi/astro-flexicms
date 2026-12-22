# Specs FlexiCMS — índice y estado

Este archivo es la **fuente única de estado** de las specs. Cada carpeta mantiene el detalle en tres documentos con roles distintos:

| Documento | Rol |
| --- | --- |
| `spec.md` | Contrato: requisitos (`Rx`/`Lx`/`Ux`) y **Definition of Done**. No se usa para el progreso. |
| `plan.md` | Análisis de brechas frente al contrato + enfoque. La línea `- **Estado:**` resume el avance. |
| `tasks.md` | Checklist de ejecución por fases. La línea `- **Estado:**` resume el avance. |

**Reglas de upkeep** (aplican a `AGENTS.md`):

- `plan.md` y `tasks.md` no pueden contradecirse; el `Estado` de ambos debe coincidir.
- El DoD de `spec.md` refleja lo marcado en `tasks.md`, no al revés.
- Toda afirmación de "implementado" cita evidencia: un script de `scripts/*-test.ts`, una fase de `tasks.md` o una ruta de código.
- Al cerrar una fase se actualizan, en el mismo commit, los tres documentos y esta tabla.

Los `Última actualización` de cada documento se Ponden al día cuando el estado cambia de veras, no en retoques de redacción.

## Resumen por área

93 specs en 25 áreas:

| Área | Specs | Estado |
| --- | --- | --- |
| [ai](ai/) | 1 | ✅ F0–F10 implementadas y verificadas (2026-12-22): `@flexicms/ai`, `@flexicms/ai-ui`, `@flexicms/plugin-ai`, chat solo admin en Admin/site, tools `content_*`, client tools + puente, superficie web, historial con retención y docs/ejemplo · ✅ F9: contexto de campo (incluidos bloques permitidos) y referencias `@campo` inline · ✅ F10: edición contextual/concurrencia, `depth` 0, `toModelOutput` y snippet de paths/conflicto · 📐 F11–F12 pendientes: poda de historial y telemetría `onUsage` |
| [configuration](configuration/) | 3 | ✅ Navegación Admin, opciones del listado y localización de contenido (F1–F6: datos, APIs, `_status` localizado y Admin) implementadas |
| [custom-components](custom-components/) | 3 | ✅ `root-components` y `field-components` (todos los slots: `Field`/`beforeInput`/`afterInput` y `Cell`/`Label`/`Error`/`Description`, R1–R11; QA visual pendiente); custom-providers con tipos/import map ✅ y composición por isla pendiente; `views`/`Filter`/`Diff` diferidos |
| [admin](admin/) | 2 | ✅ `locked-documents` implementado y verificado (Fases 0–5; `lockDocuments`/`duration`, tabla interna `flexicms_locks`, ciclo Read-Only/Take Over/Return, `overrideLock` Local/REST — cierra la brecha transversal "Document locks" y Local API L13); ✅ `preview` implementado y verificado (Fases 0–4; tipos/validación, endpoint, botón SSR/re-evaluación, i18n, docs y ejemplo) |
| [live-preview](live-preview/) | 1 | ✅ Spec completa implementada y verificada (2026-12-15; Fases 0–6): config con merge root→entity y validación, endpoint + inyección, toolbar funcional (breakpoints/Custom/zoom con floating-ui) y URL real compartida, emisores server/client con handshake robusto, popup sin huérfanos, paquete `@flexicms/live-preview`, docs y ejemplo con ambos modos — correcciones: sin reload forzado del iframe, form state vivo, cache de merges por suscripción y `where` sobre el snapshot en draft | `pnpm test:live-preview` (8 + 36), `pnpm test`, typechecks y `pnpm --dir templates/basic build` |
| [testing](testing/) | 1 | ✅ Fases 1–6 completadas; suite central Vitest, aliases migrados y runners legacy retirados |
| [access-control](access-control/) | 1 | ✅ Implementado y verificado (Fases 1–9 + F4 Access Operation 2026-12-16 vía `local-api/` L23) |
| [admin-panel](admin-panel/) | 13 | ✅ 11 completadas (incluye `collection-tree`); ⚠️ 2 con QA visual pendiente |
| [authentication](authentication/) | 2 | ✅ 100% implementado |
| [database](database/) | 7 | ⚠️ `adapter-interface` **F1–F4 ✅** (contrato + resolvedor/validación + suite de conformance exportada `@flexicms/db/conformance`, **live en verde 2026-12-11**: memory 17/17 + Postgres 18/18 + Mongo 18/18; F4 docs con ejemplo de adapter custom y referencias cruzadas cerrada; miembro opcional `normalizeGlobalTable` añadido 2026-12-13), `migrations` **F1–F5 ✅** (live 7/7 con Mongo rs0), `transactions` **F1–F4 ✅** (live 5/5), `mongodb-adapter` **F1–F6 ✅** (`url`/validación, acceso directo, opciones de documento, collation + `compatibilityOptions`, conformance común con decisiones R3.10–R3.14, corrida live con fixes de validadores/identidad), `postgres-adapter` 8/17 opciones con base operativa (R7/R8 diferidos con desviación arquitectónica: hooks de la capa Drizzle inexistente — ver `schema-hooks`) e `indexes` **F1–F4 ✅** (R1/R2 formalizados, defaults R3 `createdAt`/`updatedAt`, compuestos R4 vía `ensureCompoundIndexes`, warning R5.2; unit + live PG/Mongo en verde 2026-12-11) y `schema-hooks` **📐 propuesta** (decisión futura sobre exponer la capa declarativa de Drizzle: `beforeSchemaInit`/`afterSchemaInit`/`extendTable`/`rawTables`/`generateSchemaOutputFile`) — bloque con trabajo abierto: `postgres-adapter` (R12) |
| [email](email/) | 1 | ✅ 100% implementado |
| [ecommerce](ecommerce/) | 1 | ✅ Modelo Payload, selector Admin y título dinámico implementados |
| [fields](fields/) | 25 (24 tipos + `common`) | ✅ 24/24 tipos implementados; `richText` completo (features, toolbar/bubble menu/iconos configurables, menú de inserción `+`/slash, render fuera del Admin; textarea descartado por contrato) |
| [hooks](hooks/) | 5 | ✅ Implementado y verificado |
| [jobs-queue](jobs-queue/) | 5 | ✅ **Bloque 100% cerrado**: tasks F1–F5 (contrato, tipado compile-time `defineTask`/`defineWorkflow`, ejecución/reintentos/`JobCancelledError`, sub-tasks anidados), jobs F1–F5 (tabla interna `flexicms_jobs`, `queue()`, access, cancelación, `jobsCollectionOverrides` read-only), workflows F1–F6 (invokers tipados, runtime/reanudación/`retries`/concurrency, best practices publicadas), queues F1–F5 (runner con override puntual `processingOrder` en `run`, CLI, endpoint + `CRON_SECRET`, `autoRun`, troubleshooting publicado y **verificación live PG/Mongo en verde** que cerró el bug del adapter PG `equals: null`→`IS NULL`) y schedules F1–F4 (croner, `flexicms_jobs_stats`, lifecycle, disparadores, doc `schedule` vs `waitUntil` + live). **User docs completas en `docs-flexicms/jobs-queue/`** (quick-start-example incluido, espejo de Payload). `pnpm test:jobs` 136/136 (124 memory + 12 live), CLI 41/41, typecheck core/astro/cli y build del template en verde. El `.d.ts` con `interfaceName` se cerró el 2026-12-12 con `typescript/generating-types/` R10 (interfaces en `flexicms-types.ts`). Los cuatro disparadores (CLI, `autoRun`, endpoint, Local API) están cerrados; `schedulePublish` de versions está cableado al worker |
| [i18n](i18n/) | 1 | ⚠️ Fases 1–4 completadas, incluidos labels localizados de colecciones/campos; verificación final e interacción/QA visual (F5) pendientes |
| [local-api](local-api/) | 1 | ✅ CRUD + joins + uploads + duplicate + findDistinct + Versions/Drafts/Autosave + `locale`/`fallbackLocale` + `overrideLock` + tipos generados + `permissions` en `auth` (L23, 2026-12-16: mapa completo en `auth()`/`/me` y endpoint `GET`/`POST /api/access` — cierra F4 de access-control); corrección 2026-12-13: identidad Payload en globals (`id` normal + `globalType`, L29) y `defaultValue`; corrección 2026-12-15: `where` en lecturas draft evaluado sobre el snapshot de versión (slug cambiado en borrador) — único pendiente: parity HTTP de Versions |
| [orderable](orderable/) | 1 | ⚠️ Runtime/API/Admin implementados; faltan HTTP E2E, conformance live PostgreSQL/MongoDB y QA visual/teclado |
| [plugins](plugins/) | 5 | ✅ Infraestructura de plugins, `@flexicms/plugin-stripe` y `@flexicms/plugin-messages` implementados; S3 y Redirects pendientes |
| [queries](queries/) | 7 | ✅ Implementadas; verificaciones Mongo parciales |
| [rest-api](rest-api/) | 1 | ✅ 37/38 del contrato previo (R17/R18 cerrados) + rutas Versions/Drafts/Autosave; fix middleware 2026-12-13 (`globals`/`flexicms`/`flexicms-jobs`); pendiente HTTP E2E de Versions |
| [trash](trash/) | 1 | ✅ Soft delete, restore, access y Admin verificados con `pnpm test:trash` |
| [upload](upload/) | 3 | ⚠️ Core local + `@flexicms/storage-s3` implementados; widget Admin estilo Payload, crop funcional (drawer + servidor) y Paste URL (fallback SSRF-safe) implementados; quedan otros adapters cloud y `put` con streams |
| [typescript](typescript/) | 2 | ✅ `generating-types` F1–F6 implementadas (CLI `flexicms generate:types`, `GeneratedTypes` en la Local API, plugins/`$ref`, interfaces de jobs; cierra Local API L36, common R9 y el `.d.ts` de jobs); `ts-plugin` diferida con desviación documentada |
| [versions](versions/) | 1 | ⚠️ Runtime/UI base V1–V8 implementados (incluido el status localizado en el Admin: Changed / Currently Published / Document status, 2026-12-15; y `_status` oculto del formulario con `admin.components.Field = false`, 2026-12-18); cierre de verificación parcial; GraphQL diferido |

## Detalle

### ai

Contratos inspirados en la ergonomía de asistentes; motor sobre Vercel AI SDK (`ai` + `@ai-sdk/svelte` + proveedores oficiales del proyecto consumidor). Chat solo para administradores autenticados en dos superficies (`admin` y `site`).

| Spec | Estado | Pendiente clave | Verificación |
| --- | --- | --- | --- |
| [ai](ai/) | ✅ F0–F10 implementadas y verificadas (2026-12-22): motor AI SDK, `aiPlugin` opt-in + descriptor `admin.chat`, shell Admin condicional (default cerrado), tools `content_*` con `changes` y aprobaciones firmadas, client tools + `admin_set_form_fields`, superficie `site`, historial con colecciones internas/endpoints/retención, docs y ejemplo en template · ✅ F9 (R13.1–R13.3/R13.5): puente `DocForm` con `getFields`/`getFieldValue`/`getActiveField`/revisiones, `AiChatContext` con `fields` (opciones de select/radio y bloques permitidos con sus campos incluidos)/`activeField`/`fieldRefs`, picker `@` con scroll de opción activa y menciones inline `@Label` dentro del texto (visibles en la burbuja enviada), resolución al enviar con instrucciones centradas en el campo mencionado, `admin_read_form_fields` para leer campos concretos del draft bajo demanda, omisión de las tools built-in con `formMounted: false` · ✅ F10 (R5.8/R13.4/R14): `depth` 0 por defecto, `toModelOutput` en `defineTool`/`contentTools`, instrucciones de formulario montado vs `content_*`, conflicto atómico `{ applied: 0, conflict: true, paths }`, snippet i18n de paths/conflicto y reglas de estilo conciso/alcance (R5.8) · 📐 F11–F12 pendientes (R15–R16): poda de historial con `limits.maxHistoryChars`, telemetría `onUsage` | F11–F12 por implementar | `pnpm test:ai` (ai 40, ai-ui 19, plugin-ai 9, suite 20: SSR `admin-chat.spec.ts` + `ai/`), typechecks ai/ai-ui/astro/translations/template y `pnpm --filter @flexicms/translations test` (11); tests de F11–F12 pendientes |

### configuration

| Spec | Estado | Pendiente clave | Verificación |
| --- | --- | --- | --- |
| [admin-navigation](configuration/admin-navigation/) | ✅ Fases 1–4; `group`/`hidden` compartidos entre Collections y Globals, agrupación localizada y protección SSR | QA visual manual | `pnpm --filter flexicms-test-suite exec vitest run core/unit/admin-navigation.unit.spec.ts astro/ssr/admin-navigation.spec.ts`, `pnpm --filter @flexicms/astro typecheck`, `pnpm --dir templates/basic typecheck/build` |
| [collections/admin-list-options](configuration/collections/admin-list-options/) | ✅ R1–R3 implementados; descripción localizada y paginación configurable por colección | — | `pnpm test:admin-list-options`, `pnpm --filter @flexicms/core typecheck`, `pnpm --filter @flexicms/astro typecheck`, `pnpm --dir templates/basic typecheck/build` |
| [localization](configuration/localization/) | ✅ F1–F6 completadas: config (`locales`/`defaultLocale`/`fallback`/`filterAvailableLocales`), persistencia `localized` (JSONB PG live), `locale`/`fallbackLocale` en Local API L12 y REST R17/R18, `_status` localizado automático (F4) y F5 Admin (selector en header con popup `@floating-ui/dom`, edición por locale con aviso de cambios sin guardar, indicador `— locale` en labels, RTL y acciones `publishAllLocales`/`unpublishAllLocales`; `filterAvailableLocales` evaluado en servidor) | Refinamientos opcionales: deep-link `?locale=` y `filterAvailableLocales` en filtrado de listado | `pnpm --filter flexicms-test-suite exec vitest run core/unit/localization-config.unit.spec.ts core/integration/localization-persistence.int.spec.ts core/integration/localization-status.int.spec.ts rest-api/localization-rest.int.spec.ts astro/ssr/localization-admin.ssr.spec.ts` |

### custom-components

| Spec | Estado | Pendiente clave | Verificación |
| --- | --- | --- | --- |
| [root-components](custom-components/root-components/) | ✅ Completo: slots de inserción y reemplazo renderizados, incluido `settingsMenu` como popup floating-ui (`SettingsMenu.svelte`); verificado con typecheck, tests y build del template | `views` diferido a spec específica | `pnpm --filter @flexicms/core typecheck`, `pnpm --filter @flexicms/astro typecheck`, `test/astro/ssr/admin-settings-menu.spec.ts`, `packages/core/src/import-map/discover.test.ts` |
| [field-components](custom-components/field-components/) | ✅ R1–R11 implementados y verificados por SSR (Fases 1–6): `Field` reemplaza el input (`Field: false` lo desactiva en el formulario, paridad Payload), `beforeInput`/`afterInput` se insertan alrededor, `Cell` resuelve la celda del List View desde el import map (SSR-first, celda estándar como fallback) y `Label`/`Error`/`Description` se resuelven en `FieldWrapper` solo en la rama estándar (Opción A). ⏳ QA visual del ejemplo en `templates/basic` | QA visual en navegador de la celda de `priceInEUR` y de los reemplazos del form | `packages/core/src/flexi/types.ts`, `client-field.ts`, `admin/form-meta.ts`, `packages/core/src/admin/field-access.ts`, `packages/core/src/import-map/{discover,generate,normalize,vite-plugin}.ts`, `packages/astro/src/components/admin/{FieldRenderer,FieldWrapper,CollectionView}.svelte`, `packages/astro/src/pages/admin/c/[collection].astro` (y `trash/index.astro`), `test/astro/ssr/field-components.spec.ts`, `test/core/unit/field-components-discover.unit.spec.ts`, `test/core/unit/field-access.unit.spec.ts`, `pnpm test:field-components` (11), `pnpm test` (776 passed) |
| [custom-providers](custom-components/custom-providers/) | 📐 Propuesta; `admin.components.providers` tipado y descubierto en el import map (✅ Fase 1 parcial) | Composición de providers alrededor de cada isla Svelte, integración y QA (pendientes) | `packages/core/src/import-map/discover.test.ts` (registro); tests de composición, SSR/hidratación y aislamiento pendientes |

### access-control

| Spec | Estado | Pendiente clave | Verificación |
| --- | --- | --- | --- |
| [access-control](access-control/) | ✅ Fases 1–9 completas, field access recursivo y reflejo en el Admin; `access.read` aplicado al listado SSR, sidebar y Dashboard; F4 Access Operation (`GET`/`POST /api/access`) cerrada el 2026-12-16 por `local-api/` L23 | `access.update`/`delete` en el listado (diferido a `admin-panel/`); consumo Admin del mapa de permisos | `pnpm test:access`, `pnpm test:access:http`, `pnpm test:ssr`, `pnpm test:permissions` |

### admin-panel

| Spec | Estado | Pendiente clave | Verificación |
| --- | --- | --- | --- |
| [admin-panel/dashboard](admin-panel/dashboard/) | ✅ Shell, cards por tipo y secciones de cards por grupo localizado; sidebar móvil como drawer off-canvas con backdrop (F6, 2026-12-16) | QA adicional de modales abiertos sobre el drawer en viewport estrecho | `pnpm test:ssr`, `pnpm --filter flexicms-test-suite exec vitest run astro/ssr/admin-navigation.spec.ts`, `pnpm --dir templates/basic build` |
| [admin-panel/breadcrumb](admin-panel/breadcrumb/) | ✅ Breadcrumb en header del Admin | — | `pnpm test:breadcrumb`, `pnpm test:ssr` |
| [admin-panel/auth](admin-panel/auth/) | ✅ Login/logout/forgot/reset/verify + guard; acceso denegado redirige a `/admin/unauthorized` con página HTML localizada en `en`/`es`/`ca`/`fr` | — | `pnpm --filter flexicms-test-suite exec vitest run astro/ssr/access-denied-admin.spec.ts`, `pnpm --filter @flexicms/translations test`, `pnpm --filter @flexicms/astro typecheck` |
| [admin-panel/account](admin-panel/account/) | ✅ Perfil del usuario autenticado en `/admin/account`; idioma y tema (automatic/light/dark) en Configuración de FlexiCMS; sistema de tema claro/oscuro con variables de Payload, SSR por cookie/`Sec-CH-Prefers-Color-Scheme` y persistencia en cookie | — | `pnpm test:ssr`, `pnpm --filter flexicms-test-suite exec vitest run astro/ssr/admin-theme.spec.ts`, `pnpm --filter @flexicms/core typecheck`, `pnpm --filter @flexicms/astro typecheck` |
| [admin-panel/first-user-setup](admin-panel/first-user-setup/) | ✅ Ruta `/admin/create-first-user` (redirección `302` desde `/admin/login` cuando la colección admin está vacía), form dinámico estilo forgot-password (sin logo, campos de la colección sin `join`, i18n `Welcome`), creación segura por el pipeline de auth resistente a altas concurrentes y sesión iniciada directamente tras el alta sin `auth.verify` | Mongo sin `transaction`: recheck + índice único como limitación documentada | `pnpm test:first-user`, `pnpm --filter @flexicms/astro typecheck` |
| [admin-panel/collection-list](admin-panel/collection-list/) | ✅ Tabla configurable, placeholders `<No {label}>`, lectura del snapshot draft activo y logout (`/admin/logout`) al eliminar al usuario de la sesión propia (individual, lote o vaciar papelera) | — | `pnpm test:ssr`, `pnpm test:versions:drafts` |
| [admin-panel/collection-list-server-data](admin-panel/collection-list-server-data/) | ✅ SSR-first, sin flicker; snapshot activo cuando Drafts está habilitado | — | `pnpm test:ssr`, `pnpm test:versions:drafts` |
| [admin-panel/collection-tree](admin-panel/collection-tree/) | ✅ Fases 1–5; `admin.tree` con `parentField`/`field?`/`sortField` (obligatorio, validado contra `defaultSort`), niveles calculados en SSR y guiones en la columna resuelta y en las opciones del picker de relationship; REST `?tree=true`; sin fetch inicial | — | `pnpm --filter flexicms-test-suite exec vitest run --project unit core/unit/collection-tree.unit.spec.ts`, `pnpm --filter flexicms-test-suite exec vitest run astro/ssr/collection-tree.spec.ts`, `pnpm test:orderable`, typecheck core/astro/template |
| [admin-panel/collection-search](admin-panel/collection-search/) | ✅ `?search=` deep-linked | — | `pnpm test:ssr` |
| [admin-panel/collection-form](admin-panel/collection-form/) | ✅ create/edit/delete/duplicate; panel auth con cambio de contraseña, confirmación y Force Unlock; barra de acciones con popup floating-ui (F4.7) para Unpublish/Publish all/Unpublish all/Duplicate/Delete | `condition`/`validate` anidados | `pnpm --filter flexicms-test-suite exec vitest run astro/ssr/docform-actions-menu.spec.ts astro/ssr/docform.ssr.spec.spec.ts`, `pnpm --filter @flexicms/translations test`, `pnpm test:access` |
| [admin-panel/collection-form-toasts](admin-panel/collection-form-toasts/) | ✅ Svelte Sonner en `DocForm`; éxitos y errores globales como toast; toast de validación con listado jerárquico (`SEO → Título SEO`, `Galería 01 → URL`, `Dirección → Ciudad`) y errores inline/badges por tab, array, bloque, collapsible y group | — | `pnpm test:ssr`, `pnpm typecheck`, `pnpm build`, `test/core/unit/field-errors.unit.spec.ts` |
| [admin-panel/form-drawer](admin-panel/form-drawer/) | ⚠️ Drawers inline Relationship/Join, permisos, Drafts; Join conserva el snapshot más reciente tras guardar/cerrar y descarta refrescos obsoletos | QA visual/teclado y prueba E2E específica del fallback `drafts.validate` | `pnpm test:joins`, `pnpm test:relationship`, `pnpm test:ssr`, `pnpm test:versions`, `pnpm typecheck`, `pnpm build` |
| [admin-panel/field-sidebar](admin-panel/field-sidebar/) | ⚠️ Implementado; pendiente QA visual en navegador | `admin.position?: 'main' \| 'sidebar'` en formularios de colección | `pnpm test:admin-field-sidebar`, `pnpm test:ssr`, `pnpm typecheck`, `pnpm build`; QA visual pendiente |

### admin

Contratos inspirados en `docs/admin/` (Payload como referencia, nomenclatura canónica FlexiCMS).

| Spec | Estado | Pendiente clave | Verificación |
| --- | --- | --- | --- |
| [admin/locked-documents](admin/locked-documents/) | ✅ Fases 0–5 completadas (2026-12-12): `lockDocuments` en Collection/Global, tabla interna `flexicms_locks` con expiración lazy, ciclo del Admin (heartbeat, Read-Only/Take Over/Return, aviso de lock perdido) y `overrideLock` (default `true`) en Local/REST — cierra la brecha transversal "Document locks" y Local API L13/G7 | — | `pnpm test:locked-documents` (27/27), `pnpm test` (669/669), `pnpm --filter @flexicms/core typecheck`, `pnpm --filter @flexicms/astro typecheck`, `pnpm --dir templates/basic build` |
| [admin/preview](admin/preview/) | ✅ Implementado y verificado (Fases 0–4, R1–R7; 2026-12-13; corrección del ejemplo 2026-12-15: funnel único `/preview` compartido con Live Preview vía `generatePreviewPath`, rutas reales draft-aware — sustituye a `preview/[id].astro`, que 404-eaba): `admin.preview` en Collection/Global, resolución SSR + endpoint `POST /api/admin/preview` con auth, botón en DocForm/GlobalView con re-evaluación debounced (locale) e i18n en 4 idiomas, docs con las dos variantes Astro y ejemplo en `templates/basic` | — | `pnpm test:preview` (22/22), `pnpm test:live-preview` (7 + 28), `pnpm --dir templates/basic typecheck/build` |

### live-preview

Contratos inspirados en `docs/live-preview/` (Payload como referencia, nomenclatura canónica FlexiCMS). Spec hermana de `admin/preview/` (enlace directo vs iframe en vivo); fidelidad total confirmada: ambos modos dentro del contrato.

| Spec | Estado | Pendiente clave | Verificación |
| --- | --- | --- | --- |
| [live-preview](live-preview/) | ✅ Completa (2026-12-15, Fases 0–6): `admin.livePreview` tipado/validado con merge root→entity (`resolveLivePreviewConfig`), helper `isLivePreviewEnabled`, `POST /api/admin/live-preview/url` + `injectRoute`, URL inicial SSR, panel con toolbar floating-ui (Responsive/breakpoints/Custom/zoom) y URL real compartida con el popup, emisores `postMessage` server-side/client-side con handshake `ready` y validación de origin, popup sin huérfanos en `DocForm`/`GlobalView`, i18n en 4 idiomas, `@flexicms/live-preview` (base vanilla + hook Svelte 5), docs y ejemplo co-ubicado con ambos modos — correcciones 2026-12-15: modos en las rutas reales draft-aware tras el funnel único `/preview` compartido con `admin.preview` (patrón `/next/preview` de Payload); fix del `DataCloneError` del `postMessage` (`toCloneableData` en `post()`), enmienda R3.4 sin reload forzado del iframe (el refresh vive en el frontend, parity `RefreshRouteOnSave`; antes doble refresh y flash por save) y enmienda R4/R5/R6: form state vivo (`getFormState`), `ready()` con reintentos hasta ACK, cache de merges por suscripción, `isLoading` sin falso mount y tipos genéricos; `where` con drafts evaluado sobre el snapshot (slug cambiado en borrador) | — | `pnpm test:live-preview` (8 + 36), `pnpm test:preview` (22/22), `pnpm test` (746 passed, 41 skipped), `pnpm --filter @flexicms/{core,astro,translations,live-preview} typecheck`, `pnpm --dir templates/basic typecheck` y build. Enmienda 2026-12-17 (R5.1): form state inmediato en client-side (rAF sin debounce ni `reResolve`) y sin emisión en server-side (solo ACK; el refresco cuelga del autosave), cache de relaciones y orden por secuencia en el receptor; `ready({ mode })`. Evidencia: `pnpm test:live-preview` (10 + 37), typecheck de astro/live-preview |

### authentication

| Spec | Estado | Pendiente clave | Verificación |
| --- | --- | --- | --- |
| [authentication](authentication/) | ✅ 100% (config, campos, estrategias, R20–R27, sesiones, emails) | Gráfico GraphQL (fuera de scope) | Rutas `src/pages/api/[col]/*` |
| [authentication/username](authentication/username/) | ✅ Generación, deduplicación y backfill | — | `pnpm test:auth-hooks` |

### database

| Spec | Estado | Pendiente clave | Verificación |
| --- | --- | --- | --- |
| [adapter-interface](database/adapter-interface/) | ✅ Fases 1–4 completadas: JSDoc del contrato R1/R2, unions obligatorios/opcionales, resolvedor único de capacidades (`@flexicms/db/capabilities`), validación en `defineConfig()` y reporte informativo al inicializar; `typeof` dispersos eliminados del core; **F3: suite de conformance exportada** `runDatabaseConformance` (`@flexicms/db/conformance`, patrón `uploads:conformance`) ejecutada contra Memory/Postgres/Mongo (`pnpm test:db-conformance`) — **live en verde 2026-12-11** (memory 17/17, Postgres 18/18, Mongo 18/18; ids portables por run + hook `newId` del fixture); **F4 docs**: doc del paquete `packages/db/README.md` con ejemplo mínimo de adapter custom (R4.3) + auto-verificación con la suite, referencias cruzadas desde las cuatro specs del bloque y consolidación de los miembros añadidos fuera de fase (migrations F4, transactions F1, mongodb-adapter F2–F4) | — | `pnpm test:adapter-interface`, `pnpm test:db-conformance` (memory siempre; live condicional), `pnpm --filter @flexicms/db typecheck`, `pnpm test:suite:unit` |
| [migrations](database/migrations/) | ✅ F1–F5 completadas: formato `up`/`down` + `MigrateUpArgs`, CLI `flexicms` con 7 comandos y batches, **warning de data-loss** (clasificación con conteo, re-verificación declarativa al aplicar, push confirmado, conversión `localized` ↔ simple al guardar en dev) y F4: `migrate:create` con diff config ↔ DB (`packages/cli/src/generate.ts`: snapshot de campos efectivos, DDL vía adapter con introspección real, plantilla de transformación en su lugar, `destructive` declarado desde el diff), transacción por migración con aviso de modo degradado (R3), **anti-mix push/migraciones** (marker `_flexicms_meta`, avisos en ambos sentidos, R5.2), **`prodMigrations`** solo-producción al inicializar (R5.4) y workflows por entorno (R6, `workflows.md`) | — | `pnpm test:adapter-interface` (82), `pnpm test:cli` (26), `pnpm test:migrations` (live 7/7 — PostgreSQL + Mongo rs0, 2026-12-11), `pnpm --filter flexicms-test-suite exec vitest run core/unit/schema-push-warning.unit.spec.ts` (13) |
| [transactions](database/transactions/) | ✅ F1–F4 completadas: contrato ID sobre registro (`beginTransaction`/`commitTransaction`/`rollbackTransaction`/`transactionAdapter` + capacidad `transactionIDs`) en ambos adapters con el callback `transaction()` reimplementado sobre el mismo registro; **`req.transactionID`** compartido en anidadas vía `OperationRequest` (ventana `runWriteTransaction` con `afterChange`/`afterDelete` dentro, rollback conjunto y caveat R2.4: ID finalizado → error explícito); Mongo con `transactionOptions` (sesiones sobre replica set, probe memoizada, degradación advertida sin él); **corrida live en verde 2026-12-11** (`pnpm test:transactions` 5/5: PostgreSQL + Mongo rs0) | — | `pnpm test:adapter-interface` (99), `pnpm --filter flexicms-test-suite exec vitest run core/unit/transactions-window.unit.spec.ts` (7), `pnpm test:transactions` (live, skip sin env) |
| [mongodb-adapter](database/mongodb-adapter/) | ✅ F1–F6 completadas: F1 `url` canónico (R1.1) con `uri` deprecado + warn, validación de URL/scheme al construir, `connectOptions` (R1.2); F2 **acceso directo** — `flexicms.db.collections[slug]`/`.globals`/`.versions[slug]` nativas vía registro de nombres en `ensureSchema` (`registerDirectAccessNames`, contrato adapter-interface) con `flexicms.db` en la interface `FlexiCms` y `MongoAdapter` exportado para handles tipados; F3 **opciones de documento** — `allowAdditionalKeys` (strip en lectura, default `false`), `disableFallbackSort` (tiebreaker `id`), `useAlternativeDropDatabase` (método `dropDatabase` del contrato), `useBigIntForNumberIDs` (int64/BigInt), `bulkOperationsSingleTransaction` (ventana por fila en los bulk de la Local API); F4 **collation y compatibilidad** — `collation` con locale threadeado vía `ListOptions.locale` (default 'en') y `compatibilityOptions` exportadas (cosmosdb/documentdb/firestore, adaptadas de Payload); F5 **conformance y cierre** — suite común `@flexicms/db/conformance` + decisiones R3.10–R3.14 explícitas; F6 **corrida live en verde (2026-12-11)** con fixes: validators BSON numéricos (`number`/coordenadas aceptan int32/long/decimal), `undefined`→BSON null limpiado en create/update, `id` generada cuando falta (parity Postgres, consumida por migraciones), validator `id` feature-aware (R3.9), proxy directo tolerante a `toJSON` + fingerprint sin serializar el adapter | — | `pnpm --filter @flexicms/db test` (136), `pnpm --filter flexicms-test-suite exec vitest run core/unit/bulk-single-transaction.unit.spec.ts core/unit/collation-locale-threading.unit.spec.ts` (7), `pnpm test:mongodb-adapter` (live 7/7), `pnpm test:db-conformance` (memory 17/17 + Postgres 18/18 + Mongo 18/18 live) |
| [postgres-adapter](database/postgres-adapter/) | ⚠️ 8/17 opciones (R1–R5, R10, R13); `migrationDir` cableado y testeado (migrations F1), `allowIDOnCreate` operativo en Local API (atributo del contrato, ambas factorías), CLI entregado en `@flexicms/cli` (F2) y push ya adopta el warning de data-loss (F3, `ensureSchema`/`syncColumns`); `localesSuffix` deferida por diseño (JSONB inline, `configuration/localization/`), `blocksAsJSON` moot (blocks ya persisten como JSONB) y **R7/R8 (`beforeSchemaInit`/`afterSchemaInit`) decididos diferidos con desviación arquitectónica** (2026-12-11: hooks de la capa de schemas Drizzle de Payload, inexistente en FlexiCMS — equivalente idiomático: migraciones; índices compuestos declarativos vía `../indexes/`) | `relationshipsSuffix`; `ALTER TYPE` de columnas existentes (el diff ya clasifica esos cambios) | `pnpm test:versions:adapter`, `pnpm test:adapter-interface`, `pnpm test:migrations`, `pnpm db:migrate-timestamps`, `pnpm db:migrate-hasmany-arrays`, `pnpm --filter flexicms-test-suite exec vitest run local-api/allow-id-on-create.int.spec.ts` |
| [indexes](database/indexes/) | ✅ F1–F4 completadas: R1/R2 formalizados, R3 defaults (`createdAt`/`updatedAt` indexados en ambos adapters), R4 opción `indexes` + miembro opcional `ensureCompoundIndexes`, R5.2 warning de anidados, conformance y docs; desviaciones R5/R6/R2.2 documentadas. Evidencia: `test/core/unit/indexes-config.unit.spec.ts` (R4.2/R5.2), `test/db-conformance/indexes-adapter.int.spec.ts` (introspección live `pg_indexes`/`collection.indexes()`) | — | `pnpm test:indexes`, `pnpm --filter @flexicms/db typecheck`, `pnpm test:db-conformance`, `pnpm --filter @flexicms/db test` |
| [schema-hooks](database/schema-hooks/) | 📐 Propuesta (2026-12-11): decisión futura sobre exponer la capa declarativa de Drizzle en el adapter de Postgres (`beforeSchemaInit`/`afterSchemaInit`/`extendTable`/`rawTables`/`generateSchemaOutputFile`); hoy diferida con desviación arquitectónica — casos de uso cubiertos por `../migrations/` y `../indexes/` R4; ver `spec.md` para el diseño candidato y los triggers de re-apertura | Sin implementar; Fases 2–5 solo si se reabre la decisión | (ninguna — propuesta) |

### email

| Spec | Estado | Pendiente clave | Verificación |
| --- | --- | --- | --- |
| [email](email/) | ✅ Contrato + `@flexicms/email-nodemailer` + `@flexicms/email-resend` | Publicación real a npm | `pnpm test:email`, typecheck raíz |

### ecommerce

| Spec | Estado | Pendiente clave | Verificación |
| --- | --- | --- | --- |
| [product-variations](ecommerce/product-variations/) | ✅ Slugs/fields Payload, selector Svelte con bootstrap SSR, título derivado en vivo y validación; drafts incompletos hasta Publish (`drafts.validate` permite modo estricto); migración probada con adapter transaccional | Fuera de alcance: matriz inline, checkout, inventario transaccional y versions; `title` read-only por diseño | `pnpm run test:product-variations`, `pnpm run test:join-create-prefill`, `pnpm run test:ssr`, `pnpm run typecheck`, `pnpm run build`, `pnpm run db:migrate-product-variations` |

### fields

| Spec | Estado | Pendiente clave | Verificación |
| --- | --- | --- | --- |
| [fields/common](fields/common/) | ✅ Infraestructura común (23 tipos, labels de campo localizables para el Admin, `condition`/`validate`/`defaultValue`, hooks, `access` recursivo) y `localized` de valores de contenido (`configuration/localization/` F1–F2); `admin.components.Field`/`beforeInput`/`afterInput` en `custom-components/field-components/` | Layout (`width`), `virtual`, `Filter`/`Diff` y blocks/Lexical, `condition` anidada (`Cell`/`Label`/`Error`/`Description` ya implementados en `custom-components/field-components/` R8–R11) | `pnpm test:fields:option2`, `pnpm test:select`, `pnpm test:admin-field-sidebar`, `pnpm --filter flexicms-test-suite exec vitest run core/unit/collection-labels.unit.spec.ts core/unit/localization-config.unit.spec.ts` |
| [fields/text](fields/text/) | ✅ Banco de pruebas | `hasMany`, layout | `pnpm test:oleada:a` |
| [fields/slug](fields/slug/) | ✅ Nativo; Lock/Unlock + Generate explícito, sin regeneración al teclear ni al guardar; `{name}_locked` y `disableUnique` | Cobertura HTTP de regeneración explícita y colisión `unique` | `pnpm test:fields:option2`, `pnpm test:local-api`, `pnpm test:versions:adapter` |
| [fields/checkbox](fields/checkbox/) | ✅ | — | `pnpm test:oleada:a` |
| [fields/number](fields/number/) | ✅ `min`/`max` | `hasMany` (UI y validación per-ítem) | `pnpm test:oleada:a` |
| [fields/date](fields/date/) | ✅ Casting, ISO 8601 y validación | `admin.date` y picker configurable | `pnpm test:oleada:a` |
| [fields/email](fields/email/) | ✅ | — | `pnpm test:oleada:a` |
| [fields/code](fields/code/) | ✅ | `admin.editorOptions`, resaltado por `admin.language` | `pnpm test:oleada:a` |
| [fields/json](fields/json/) | ✅ | — | `pnpm test:oleada:a` |
| [fields/radio](fields/radio/) | ✅ | `admin.layout` | `pnpm test:oleada:a` |
| [fields/select](fields/select/) | ✅ single + `hasMany` | `isSearchable` (documentado, sin UI) | `pnpm test:oleada:a` |
| [fields/point](fields/point/) | ✅ Con capa geo | — | `pnpm test:geo` |
| [fields/upload](fields/upload/) | ✅ Tipo, persistencia, UI Admin estilo Payload (drawers + BulkUploadForm + CollectionView picker con selección conectada) | — | `pnpm test:upload-field*` |
| [fields/relationship](fields/relationship/) | ✅ Simple/polimórfica + picker Admin de tags, dropdown y drag-and-drop; hidrata labels ID-only al editar | Cobertura HTTP/UI completa, round-trip PG/Mongo, migración simple→polimórfica | `pnpm test:relationship`, `pnpm test:endpoints` |
| [fields/relationship/relationship-migrations](fields/relationship/relationship-migrations/) | 📐 Propuesta, no implementada | Detección de drift y migración scoped en el Admin | `pnpm db:migrate-hasmany-arrays` (global) |
| [fields/rich-text](fields/rich-text/) | ✅ Editor Tiptap + persistencia JSONB/Mongo + validación estricta/`required` + bloques embebidos (R6, `flexiBlock`, con `attrs.id` persistido) + `editor.features`/toolbar/bubble menu/iconos (R5.7–R5.9) + menú de inserción **+**/slash (R5.10) + render público `richTextToHtml`/`RichTextRenderer` (R5.6) + errores de bloques embebidos en validación cliente/campo/toast | Degradación a textarea descartada por contrato (R5.6/Desviaciones) | `pnpm test:richtext` + `pnpm --filter @flexicms/db test` |
| [fields/array](fields/array/) | ✅ Fases 1–5; arrays vacíos JSONB preservan `[]`; `id` UUID persistido por fila | — | `pnpm test:oleada`, `pnpm test:versions:adapter` (PostgreSQL) |
| [fields/blocks](fields/blocks/) | ⚠️ Núcleo + `blockReferences`/`filterOptions`; `[]` persiste como array JSONB y `{}` legado se normaliza; `id` UUID persistido por bloque; integración con `richText` (nodo `flexiBlock` embebido) ✅ | Validación manual de la UI | `pnpm test:versions:drafts`, `pnpm test:versions:adapter` (PostgreSQL), `pnpm test:oleada`, `pnpm test:richtext` |
| [fields/group](fields/group/) | ✅ Groups estructurales (`name`) y presentacionales (sin `name`), también dentro de objetos estructurales | — | `pnpm test:oleada`, `pnpm --filter flexicms-test-suite exec vitest run core/unit/field-hooks.unit.spec.ts`, typecheck core/astro |
| [fields/tabs](fields/tabs/) | ⚠️ Núcleo implementado | UI fina de pestañas | `pnpm test:oleada` |
| [fields/row](fields/row/) | ✅ Transparente a datos | Suma exacta de `width` = 100% (UI fina) | `pnpm test:oleada` |
| [fields/collapsible](fields/collapsible/) | ✅ Transparente a datos + `label` dinámico `({ data, path })` (validación, serialización, resolución reactiva/localizada, errores) | — | `pnpm test:oleada`, `pnpm --filter flexicms-test-suite exec vitest run core/unit/collapsible-label.unit.spec.ts astro/ssr/collapsible-label-ssr.spec.ts`, typecheck core/astro |
| [fields/ui](fields/ui/) | ⚙️ HTML allowlist y link HTTPS declarativo implementados | QA manual del link en navegador | `pnpm test:fields:option2` |
| [fields/join](fields/join/) | ✅ Local API, prefill contextual, tabla Admin sin Type con Edit/create drawer y paridad visual Payload (tabla + column selector) | QA visual/teclado del drawer pendiente | `pnpm run test:join-create-prefill`, `pnpm test:joins` (32 checks), `pnpm test:ssr`, typecheck/build |
| [fields/default-fields](fields/default-fields/) | ✅ Overrides de `id` (custom `text`/`number`), timestamps y `deletedAt`, auth/upload y `_status` con Drafts implementados | Migración manual del tipo de `id` en tablas existentes | `pnpm test:fields:option2`, `pnpm --filter flexicms-test-suite exec vitest run core/integration/default-fields-custom-id.int.spec.ts` |

### hooks

| Spec | Estado | Pendiente clave | Verificación |
| --- | --- | --- | --- |
| [hooks/overview](hooks/overview/) | ✅ Ejecutor común, `context`, `afterError` raíz | Que las respuestas 403/404 directas también pasen por `afterError` | `pnpm test:hooks`, `pnpm test:context` |
| [hooks/context](hooks/context/) | ✅ Contexto aislado por operación | — | `pnpm test:context` |
| [hooks/collections](hooks/collections/) | ✅ Lifecycle single y bulk, auth hooks | — | `pnpm test:collection-hooks` |
| [hooks/globals](hooks/globals/) | ✅ Lectura y actualización singleton | — | (sin suite dedicada: el test de origen estaba vacío) |
| [hooks/fields](hooks/fields/) | ✅ Hooks por campo en la capa de operaciones, incluido `beforeDuplicate` desde `flexicms.duplicate` | — | `pnpm test:field-hooks` |

### local-api

| Spec | Estado | Pendiente clave | Verificación |
| --- | --- | --- | --- |
| [local-api](local-api/) | ✅ CRUD, joins, uploads, duplicate, findDistinct, Versions/Drafts/Autosave, `locale`/`fallbackLocale` (L12, vía `configuration/localization/`), `overrideLock` (L13, vía `admin/locked-documents/`) y `permissions` en `auth` (L23, 2026-12-16: `computePermissions` reutiliza `resolveAccess`; mapa en `AuthResult`/`GET /me` y `GET`/`POST /api/access`); corrección 2026-12-13: bootstrap de globals con `id` normal + `globalType` y `defaultValue`; corrección 2026-12-15: `where` con `draft: true` aplicado al snapshot de versión (`test/core/integration/draft-slug-query.int.spec.ts`) | Tipos generados cerrados (2026-12-12, `typescript/generating-types/`); falta parity HTTP de Versions; seguimiento: reflejo de field access y consumo Admin del mapa | `pnpm test:local-api`, `pnpm test:permissions` (14/14), `pnpm test:versions:api`, `pnpm test:versions:drafts`, `test/core/integration/localization-persistence.int.spec.ts`, `pnpm test` (763 passed) |

### i18n

| Spec | Estado | Pendiente clave | Verificación |
| --- | --- | --- | --- |
| [i18n](i18n/) | ⚠️ Fases 1–4 completas; labels de Collection/Field por idioma con fallback; F5 parcial: catálogo Admin `en`/`es`/`ca`/`fr`, contexto por isla, selector y preferencia anónima; SSR/typecheck/build verificados | Falta interacción browser y QA visual; no cubre locale de contenido/API | `pnpm --filter flexicms-test-suite exec vitest run astro/ssr/admin-i18n-ssr.spec.ts`, `pnpm test:ssr`, `pnpm --filter @flexicms/translations test`, `pnpm --filter @flexicms/astro typecheck`, `pnpm --dir templates/basic build` |

### jobs-queue

Contratos inspirados en `docs/jobs-queue/` (Payload como referencia, nomenclatura canónica FlexiCMS: `flexicms.jobs.*`, `req.flexicms`, colección interna `flexicms_jobs` al estilo `flexicms_sessions`, CLI `flexicms jobs:run`, endpoints `/api/flexicms-jobs/*`). Handler file paths diferidos (sin Next.js bundling); `autoRun` arranca desde la integración de Astro solo en servidor persistente.

| Spec | Estado | Pendiente clave | Verificación |
| --- | --- | --- | --- |
| [jobs-queue/tasks](jobs-queue/tasks/) | ✅ F1–F5 completas: contrato/validación, tipado compile-time `defineTask` (input/output desde schemas), ejecución/reintentos/`shouldRestore`/`JobCancelledError` por el runner y **F5 sub-tasks anidados** (`tasks`/`inlineTask` en handlers de task con la fábrica de invokers compartida `createTaskInvokers`, ids estables, `addParentToTaskLog` → `JobLogEntry.parentTaskSlug`) | — (cerrado el 2026-12-12 por `typescript/generating-types/` R10: `SendEmailTask`/`SendEmailTaskOutput` en `flexicms-types.ts`) | `pnpm test:jobs` 136/136 (124 memory + 12 live: config-validation + typing + runner/workflows + subtasks + jobs.int + live), `pnpm --filter @flexicms/core typecheck` |
| [jobs-queue/workflows](jobs-queue/workflows/) | ✅ F1–F6 completas: contrato/validación, tipado del handler vía `defineWorkflow` e **invokers `tasks.<slug>` tipados en compile-time** (registro explícito como segundo argumento, decisión D6), invokers runtime con reanudación desde punto de fallo, `retries` de workflow (herencia/`0`), concurrency operativa y **F6 best practices publicadas** (`docs-flexicms/jobs-queue/workflows.md`) | `.d.ts` (diferido a la generación de tipos global) | `pnpm test:jobs` 136/136 (124 memory + 12 live: workflows.int + runner.int + tasks.typing + subtasks.int + live) |
| [jobs-queue/jobs](jobs-queue/jobs/) | ✅ F1–F5 completas: colección interna `flexicms_jobs` (`packages/core/src/jobs/table.ts`, con `cancelledAt` desde F4) creada por `ensureSchema`, índice compuesto `queue+processing+waitUntil`, `concurrencyKey` condicional, invisible a REST/Admin sin override y registrada en `registerDirectAccessNames` (Mongo); `flexicms.jobs.queue()` con validación, `waitUntil`/`log`/`queue` default, `concurrencyKey` con `supersedes` y `deleteJobOnComplete` (aplicado por el runner); access `jobs.access.queue` (`packages/core/src/jobs/access.ts`) y cancelación `cancel`/`cancelByID` con `cancelledAt` + `jobs.access.cancel` + `JobCancelledError`; **F5 `jobsCollectionOverrides`** (`applyJobsCollectionOverrides` al crear la instancia con shape default `DefaultJobsCollection` — read autenticado, escrituras denegadas, hidden —, registro read-only en el Admin/REST, CRUD genérico denegado por defecto y tabla seguida por `ensureJobsTable`). **Nota:** `processingOrder` se retiró de `queue()` (2026-12-11) — en el runtime de Payload es un no-op; el override puntual vive en `flexicms.jobs.run({ processingOrder })` (`../queues/` F1, desviación documentada) | — | `pnpm test:jobs` 136/136 (124 memory + 12 live: jobs-table + jobs.int incl. describe R5 + runner.int + live), `pnpm --filter @flexicms/core typecheck` |
| [jobs-queue/schedules](jobs-queue/schedules/) | ✅ F1–F4 completadas y DoD 1–8 cerrado: parser cron compartido (`croner`, 5/6 campos, `isCronParseable` validado en `defineConfig`), global interno `flexicms_jobs_stats` (fila única, D5) con `lastScheduled` por queueable-key, lifecycle R3 (`beforeSchedule` default anti-duplicado con `countRunnableOrActiveJobsForQueue` exportada, encolado con `waitUntil` de próxima ocurrencia, `afterSchedule`), `handleSchedules` por Local API + endpoint `/api/flexicms-jobs/handle-schedules` (access `run` siempre, D6) + CLI `flexicms jobs:handle-schedules`; el endpoint `/run` de queues cumple su doble propósito y `autoRun` (queues F4) dispara schedules de su cola salvo `disableScheduling`; **user docs publicadas** en `docs-flexicms/jobs-queue/schedules.md` con la distinción `schedule` vs `waitUntil` y **live PG/Mongo en verde 2026-12-11** (`live-adapters.int.spec.ts`) | — | `pnpm test:jobs` (schedules.int 13 + auto-run.int + live 12), `packages/cli/tests/jobs-cli.test.ts` (41), typecheck core/astro/cli |
| [jobs-queue/queues](jobs-queue/queues/) | ✅ F1–F5 completadas: runner `flexicms.jobs.run`/`runByID` con recogida FIFO/`processingOrder` (incl. **override puntual `processingOrder` por invocación**, parity `RunJobsArgs` de Payload — la opción muerta de `queue()` se retiró), `waitUntil`, reintentos, cancelación entre tasks, exclusión por `concurrencyKey` y `deleteJobOnComplete`; CLI `flexicms jobs:run` con `--cron`/`--queue`/`--limit`/`--all-queues`/`--handle-schedules` (IO y sleep inyectables, D3 sin access); endpoint `GET /api/flexicms-jobs/run` con `jobs.access.run` **siempre** evaluado (patrón `CRON_SECRET`) y doble propósito con schedules; `autoRun`/`shouldAutoRun` tipados y validados, tick puro en `@flexicms/core/jobs/auto-run`, timers en `@flexicms/astro/jobs/auto-run` (integración en dev + `startAutoRun()` para entrypoints Node, detección serverless, teardown HMR); **troubleshooting canónico publicado** en `docs-flexicms/jobs-queue/queues.md` y **verificación live PG/Mongo en verde 2026-12-11** (`live-adapters.int.spec.ts`, 12 tests: end-to-end, LIFO puntual, `waitUntil`, reintentos, cancelación, `handleSchedules`) — la corrida detectó y cerró el bug del adapter PG `equals: null`→`IS NULL` (caso permanente en `@flexicms/db/conformance` + paridad del fake memory) | Multi-runner diferido (D2, single-runner por cola en V1) | `pnpm test:jobs` 136/136 (124 memory + 12 live), CLI 41/41, typecheck core/astro/cli y build del template |

### orderable

| Spec | Estado | Pendiente clave | Verificación |
| --- | --- | --- | --- |
| [orderable](orderable/) | ⚠️ F1–F5 implementadas; pruebas locales y build pasan | HTTP E2E de mutation; ejecutar casos live con `DATABASE_URL`/`MONGO_URI` y QA visual/teclado; conformance Drafts/Versions live | `pnpm test:orderable` (casos live condicionales), `pnpm test:ssr`, `pnpm typecheck`, `pnpm build` |

### trash

| Spec | Estado | Pendiente clave | Verificación |
| --- | --- | --- | --- |
| [trash](trash/) | ✅ R1–R8 implementados y verificados, incluido el override `date` de `deletedAt` y el filtro con Drafts activos sobre la fila base (corrección 2026-12-16) | — | `pnpm test:trash`, `pnpm --filter flexicms-test-suite exec vitest run core/integration/trash-drafts-find.int.spec.ts`, `pnpm typecheck`, `pnpm test:versions`, `pnpm test:ssr` |

### plugins

| Spec | Estado | Pendiente clave | Verificación |
| --- | --- | --- | --- |
| [plugins](plugins/) | ✅ Pipeline síncrono y composición verificados con Stripe y Messages | Plugins S3 y Redirects (diferidos) | `pnpm test:plugins`, `pnpm test:plugin-stripe`, `pnpm test:plugin-messages`, `pnpm typecheck`, `pnpm test`, `pnpm build` |
| [plugins/storage-s3](plugins/storage-s3/) | 📐 Wrapper multi-colección propuesto sobre `@flexicms/storage-s3`; adapter directo ya existe | Factory `s3Storage`, selección de colecciones y tests | `pnpm test:storage-s3` + tests plugin (pendientes) |
| [plugins/redirects](plugins/redirects/) | 📐 Spec propuesta sobre el core de plugins disponible | Package/colección de reglas; sin runtime redirect | Tests del plugin (pendientes) |
| [plugins/messages](plugins/messages/) | ✅ Plugin demostrador añade `messages` y sus campos; relación a `users` validada | — | `pnpm test:plugin-messages`, typecheck, `pnpm test`, `pnpm build` |
| [plugins/stripe](plugins/stripe/) | ✅ Nested REST/`stripeProxy`, sync customers/products, webhooks y link Admin Svelte | Checkout/carrito lo valida la aplicación; sync limitado a customers/products | `pnpm test:plugin-stripe`, `pnpm test`, `pnpm typecheck`, `pnpm build` |

### queries

| Spec | Estado | Pendiente clave | Verificación |
| --- | --- | --- | --- |
| [queries/where-operators](queries/where-operators/) | ✅ 29/29 operadores; `equals: null`/`not_equals: null` con semántica `IS (NOT) NULL` en los tres motores (bugfix PG 2026-12-11 detectado por la corrida live de jobs, caso permanente en `@flexicms/db/conformance`) | — | `pnpm test`, `pnpm test:db-conformance` |
| [queries/select](queries/select/) | ✅ R1–R22 | `forceSelect` en `Global` (no soportado por el contrato de Payload) | `pnpm test:select` |
| [queries/depth](queries/depth/) | ✅ R1–R12 | — | `pnpm test:local-api` |
| [queries/pagination](queries/pagination/) | ✅ R1–R17 | — | `pnpm test:local-api` |
| [queries/sort](queries/sort/) | ✅ R1–R11 | Verificación live en Mongo | `pnpm test` |
| [queries/geo-operators](queries/geo-operators/) | ✅ `near`/`within`/`intersects` | — | `pnpm test:geo` |
| [queries/geo-nested](queries/geo-nested/) | ⚠️ Implementado; sin integración E2E anidada activa desde que se retiró el fixture `places` | Mongo sin asserts E2E; sin PostGIS para anidados | `pnpm test:geo` cubre geo top-level, no anidado |

### rest-api

| Spec | Estado | Pendiente clave | Verificación |
| --- | --- | --- | --- |
| [rest-api](rest-api/) | ✅ 37/38 del contrato previo (incluidos `locale`/`fallback-locale` R17/R18 vía `configuration/localization/`) + rutas Versions/Drafts/Autosave; fix de middleware 2026-12-13 para prefijos reservados | HTTP E2E específico Versions | `pnpm test:endpoints`, `pnpm test:method-override`, `pnpm test:http`, `test/rest-api/localization-rest.int.spec.ts`; parser `pnpm test:versions:rest` |

### versions

| Spec | Estado | Pendiente clave | Verificación |
| --- | --- | --- | --- |
| [versions](versions/) | ⚠️ V1–V8 runtime/UI base y ciclo Autosave→Publish→Autosave implementados; `schedulePublish` cableado (V4.11: job con `waitUntil`, task interno ejecutado por el worker, UI y endpoint del Admin); listado Admin muestra snapshot Draft/Autosave activo; badges combinables, errores inline y autosave fallido sin reintentos repetidos; corrección 2026-12-15: con `_status` localizado se resuelve el locale activo del Admin (`isPublishedForLocale`/`statusFromCookie`) y se restauran `Changed`, `Currently Published` y `Document status`; corrección 2026-12-18: `_status` inyectado con `admin.components.Field = false` y sin sidebar para no mostrarlo como campo editable (paridad Payload); `localizeStatus` retirado (V1.6 sustituida por `configuration/localization/` F4); GraphQL diferido | Mongo live/conformance, REST HTTP E2E, QA Admin visual/teclado, cross-tab/multiwriter autosave, uploads draft/restore | `pnpm test:versions` 15/15 (`test/versions/schedule-publish.int.spec.ts`), `pnpm test:versions:adapter` (PostgreSQL), `test/core/integration/localization-status.int.spec.ts`, `test/astro/ssr/versions-admin-test.spec.ts`, `pnpm test:jobs` 136/136 (124 memory + 12 live; `test/jobs-queue/rest.int.spec.ts`), `test/astro/ssr/schedule-publish-admin.spec.ts`, typecheck/build |

### upload

| Spec | Estado | Pendiente clave | Verificación |
| --- | --- | --- | --- |
| [upload](upload/) | ✅ Storage local, Local API/REST multipart, serving protegido, Image Sizes, Admin (widget estilo Payload), crop con Sharp (drawer Admin + `uploadEdits.crop` Local/REST), Paste URL con fallback server-side SSRF-safe, prefixes, conformance de adapters y runtime de `disableAccessControl`/`generateURL` | Otros packages cloud, focal point y controles para campos complejos | `pnpm test:uploads`, `pnpm test:uploads:edits`, `pnpm test:uploads:prefixes`, `pnpm test:uploads:conformance`, `pnpm test:uploads:public-url`, `pnpm test:uploads:http`, `pnpm test:storage-s3`, `test/astro/ssr/docform.ssr.spec.spec.ts` |
| [upload/filename-urls](upload/filename-urls/) | ✅ URLs de serving y rename | — | `pnpm test:uploads` |
| [upload/storage-adapters](upload/storage-adapters/) | ⚠️ Contrato + adapter local + `@flexicms/storage-s3` (S3/S3-compatible) + suite de conformidad y runtime de `generateURL` opt-in | Otros packages cloud y `put` con `ReadableStream` | `pnpm test:storage-s3`, `pnpm test:uploads:conformance`, `pnpm test:uploads:public-url` |

### typescript

Contratos inspirados en `docs/typescript/` (Payload como referencia, nomenclatura canónica FlexiCMS: CLI `flexicms generate:types`, fichero `flexicms-types.ts`).

| Spec | Estado | Pendiente clave | Verificación |
| --- | --- | --- | --- |
| [typescript/generating-types](typescript/generating-types/) | ✅ F1–F6 completadas (2026-12-12): CLI `flexicms generate:types` sin BD, bloque `typescript` validado, generación sobre config **post-plugins** (colecciones de plugins tipadas gratis), 23 tipos de campo + auth + globals, `interfaceName` con hoisting y warnings, `$ref` externos, `declare module '@flexicms/core/flexi/types'` + `GeneratedTypes` cableado a la Local API, patrón plugins → `typescript.schema` e interfaces de tasks/workflows (R10) — user docs en `docs-flexicms/typescript/` | — (`ts-plugin` sigue diferida) | `pnpm test:types` (12 + tsc aislado), `pnpm test:cli` (45), `pnpm --dir templates/basic typecheck`, `templates/basic/flexicms-types.ts` (corrida real idempotente) |
| [typescript/ts-plugin](typescript/ts-plugin/) | 📐 Propuesta diferida (2026-12-12) — plugin del TS Language Service para validar paths de custom components en IDE; requiere introducir el tipo branded `FlexiComponent` (hoy `string | string[]` planos → falsos positivos) y es experimental en Payload; convenciones sin aliases (R8) | Sin implementar; Fases 1–4 solo si se reabre (triggers: custom-components estabilizado, demanda real) | (ninguna — propuesta) |

## Brechas transversales (sin spec propia todavía)

Registro histórico de brechas transversales y su estado actual (la mayoría ya tiene `spec.md` propio y está cerrada; se conserva por las desviaciones documentadas):

- **Localización de contenido y APIs** — tiene spec propia desde 2026-11-25: `configuration/localization/` desbloquea `locale`/`fallback-locale` (REST R17/R18, Local API L12), `localized` en campos y la localización automática del `_status` (versions; sustituye su opción `localizeStatus`). `localesSuffix` y `addLocalesToRequestFromData` no están cubiertos por esa spec. La spec `i18n/` sigue cubriendo solo la traducción de la interfaz Admin.
- **Trash** — tiene spec y runtime propios (`trash/`) que inyectan `deletedAt`; la desviación pendiente de `fields/default-fields` quedó cerrada.
- **Jobs queue/worker** — tiene specs desde 2026-12-11: `jobs-queue/` (tasks, workflows, jobs, schedules, queues) desbloquea `schedulePublish` (`versions/` V4.11). La doc de referencia vive en `docs/jobs-queue/` (inspiración Payload con nomenclatura canónica FlexiCMS) y la **doc de usuario publicada en `docs-flexicms/jobs-queue/`** (overview, quick-start-example, jobs, tasks, workflows con best practices, queues con troubleshooting, schedules con `schedule` vs `waitUntil`). Completadas: F1–F5 de jobs (tabla interna, `flexicms.jobs.queue()`, access `queue`, cancelación `cancel`/`cancelByID` y `jobsCollectionOverrides` read-only), F1–F5 de tasks (contrato, tipado, ejecución/reintentos/`JobCancelledError` y sub-tasks anidados con invokers compartidos e `addParentToTaskLog`), F1–F6 de workflows (invokers tipados en compile-time con registro explícito, runtime/reanudación/`retries`/concurrency y best practices), **F1–F4 de schedules** (parser cron `croner`, `flexicms_jobs_stats`, lifecycle con anti-duplicado/idempotencia, `handleSchedules` vía Local API + endpoint + CLI) y **F1–F5 de queues** (runner `flexicms.jobs.run`/`runByID` con override puntual `processingOrder` en `run`, CLI `flexicms jobs:run`, endpoint `/api/flexicms-jobs/run` con doble propósito, `autoRun`/`shouldAutoRun` con timers en la integración de Astro y troubleshooting publicado). Los cuatro disparadores (CLI, `autoRun`, endpoint, Local API) están cerrados (`pnpm test:jobs` 136/136 — 124 memory + 12 live, CLI 41/41; queues F5: loop `--cron` resiliente y validación compartida de `autoRun`). `schedulePublish` de `versions/` está cableado al worker (V4.11; `test/versions/schedule-publish.int.spec.ts`). Sin pendientes: el `.d.ts` con `interfaceName` se cerró el 2026-12-12 con `typescript/generating-types/` R10. **Live cerrado 2026-12-11**: `test/jobs-queue/live-adapters.int.spec.ts` (12 tests PG+Mongo) detectó y cerró el bug del adapter PG `{ equals: null }` → `IS NULL` (caso permanente en `@flexicms/db/conformance` + paridad del fake memory).
- **Document locks** — cerrado el 2026-12-12 por `admin/locked-documents/` (Fases 0–5): `lockDocuments`/`duration`, tabla interna `flexicms_locks`, ciclo del Admin (Read-Only/Take Over/Return, heartbeat, aviso de lock perdido) y `overrideLock` (default `true`) en Local/REST. Cierra Local API L13 (G7 de `local-api/`); `pnpm test:locked-documents` 27/27.
- **GraphQL** — citado como fuera de scope en todas las specs.
- **Generación de tipos TypeScript** — resuelta el 2026-12-12: `typescript/generating-types/` F1–F6 implementadas cierran Local API L36, `typescriptSchema` (common R9) y el `.d.ts` con `interfaceName` de `jobs-queue/tasks|workflows`. CLI `flexicms generate:types` sin BD, `GeneratedTypes` cableado a la Local API (D1: `declare module '@flexicms/core/flexi/types'`), `localized` como mapa por locale (D2), plugins/`$ref` y user docs en `docs-flexicms/typescript/`. `typescript/ts-plugin/` queda diferida con desviación documentada (tipo branded `FlexiComponent`, sin aliases, experimental en Payload).
