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

62 specs en 13 áreas:

| Área | Specs | Estado |
| --- | --- | --- |
| [access-control](access-control/) | 1 | ✅ Implementado y verificado (Fases 1–9) |
| [admin](admin/) | 9 | ✅ 7 completadas; ⚠️ 1 con QA visual pendiente; 📐 1 propuesta |
| [authentication](authentication/) | 2 | ✅ 100% implementado |
| [database](database/) | 1 | ⚠️ 5/17 opciones del adapter Postgres |
| [email](email/) | 1 | ✅ 100% implementado |
| [ecommerce](ecommerce/) | 1 | ✅ Modelo Payload, selector Admin y título dinámico implementados |
| [fields](fields/) | 25 (24 tipos + `common`) | ⚠️ 23/23 tipos implementados; `richText` sin validación, Mongo ni `blocks` |
| [hooks](hooks/) | 5 | ✅ Implementado y verificado |
| [local-api](local-api/) | 1 | ✅ CRUD + joins + uploads + `duplicate` + `findDistinct`; ⚠️ sin regresión específica de field access para `findDistinct`; pendientes i18n/locks/permissions/tipos |
| [plugins](plugins/) | 5 | ✅ Infraestructura de plugins, `@flexicms/plugin-stripe` y `@flexicms/plugin-messages` implementados; S3 y Redirects pendientes |
| [queries](queries/) | 7 | ✅ Implementadas; verificaciones Mongo parciales |
| [rest-api](rest-api/) | 1 | ✅ 35/36 (97%) |
| [upload](upload/) | 3 | ⚠️ Core local + `@flexicms/storage-s3` implementados; quedan otros adapters cloud y `put` con streams |

## Detalle

### access-control

| Spec | Estado | Pendiente clave | Verificación |
| --- | --- | --- | --- |
| [access-control](access-control/) | ✅ Fases 1–9 completas, field access recursivo y reflejo en el Admin | Endpoint `POST /api/access` y gate CRUD del listado (diferidos a `admin/`) | `pnpm test:access`, `pnpm test:access:http` |

### admin

| Spec | Estado | Pendiente clave | Verificación |
| --- | --- | --- | --- |
| [admin/dashboard](admin/dashboard/) | ✅ Shell del admin | — | `pnpm test:ssr` |
| [admin/auth](admin/auth/) | ✅ Login/logout/forgot/reset/verify + guard | — | `pnpm test:auth-hooks` |
| [admin/first-user-setup](admin/first-user-setup/) | 📐 Propuesta; pendiente de implementación | Ruta `/admin/setup`, creación segura y atómica del primer usuario | Tests de bootstrap (pendientes) |
| [admin/collection-list](admin/collection-list/) | ✅ Tabla configurable | — | `pnpm test:ssr` |
| [admin/collection-list-server-data](admin/collection-list-server-data/) | ✅ SSR-first, sin flicker | — | `pnpm test:ssr` |
| [admin/collection-search](admin/collection-search/) | ✅ `?search=` deep-linked | — | `pnpm test:ssr` |
| [admin/collection-form](admin/collection-form/) | ✅ create/edit/delete/duplicate | `condition`/`validate` anidados | `pnpm test:ssr`, `pnpm test:access` |
| [admin/collection-form-toasts](admin/collection-form-toasts/) | ✅ Svelte Sonner en `DocForm`; éxitos y errores globales como toast | — | `pnpm test:ssr`, `pnpm typecheck`, `pnpm build` |
| [admin/field-sidebar](admin/field-sidebar/) | ⚠️ Implementado; pendiente QA visual en navegador | `admin.position?: 'main' \| 'sidebar'` en formularios de colección | `pnpm test:admin-field-sidebar`, `pnpm test:ssr`, `pnpm typecheck`, `pnpm build`; QA visual pendiente |

### authentication

| Spec | Estado | Pendiente clave | Verificación |
| --- | --- | --- | --- |
| [authentication](authentication/) | ✅ 100% (config, campos, estrategias, R20–R27, sesiones, emails) | Gráfico GraphQL (fuera de scope) | Rutas `src/pages/api/[col]/*` |
| [authentication/username](authentication/username/) | ✅ Generación, deduplicación y backfill | — | `pnpm test:auth-hooks` |

### database

| Spec | Estado | Pendiente clave | Verificación |
| --- | --- | --- | --- |
| [database/postgres-adapter](database/postgres-adapter/) | ⚠️ 5/17 opciones + sistema de migraciones | `schemaName`, `*Suffix`, `readReplicas`, `blocksAsJSON` (varios diferidos) | `pnpm db:migrate-timestamps`, `pnpm db:migrate-hasmany-arrays` |

### email

| Spec | Estado | Pendiente clave | Verificación |
| --- | --- | --- | --- |
| [email](email/) | ✅ Contrato + `@flexicms/email-nodemailer` + `@flexicms/email-resend` | Publicación real a npm | `pnpm test:email`, typecheck raíz |

### ecommerce

| Spec | Estado | Pendiente clave | Verificación |
| --- | --- | --- | --- |
| [product-variations](ecommerce/product-variations/) | ✅ Slugs/fields Payload, selector Svelte con bootstrap SSR, título derivado en vivo y validación; migración probada con adapter transaccional | Fuera de alcance: matriz inline, checkout, inventario transaccional y versions; `title` read-only por diseño | `pnpm run test:product-variations`, `pnpm run test:join-create-prefill`, `pnpm run test:ssr`, `pnpm run typecheck`, `pnpm run build`, `pnpm run db:migrate-product-variations` |

### fields

| Spec | Estado | Pendiente clave | Verificación |
| --- | --- | --- | --- |
| [fields/common](fields/common/) | ✅ Infraestructura común (23 tipos, `condition`/`validate`/`defaultValue`, hooks, `access` recursivo) | Layout (`width`), `localized`, `virtual`, `admin.components.*`, `condition` anidada | `pnpm test:fields:option2`, `pnpm test:select`, `pnpm test:admin-field-sidebar` |
| [fields/text](fields/text/) | ✅ Banco de pruebas | `hasMany`, layout | `pnpm test:oleada:a` |
| [fields/slug](fields/slug/) | ✅ Nativo (Opción 2); edit respeta flag guardado y defaults | Cobertura E2E de PATCH y colisión `unique` | `pnpm test:fields:option2`, `pnpm test:local-api` |
| [fields/checkbox](fields/checkbox/) | ✅ | — | `pnpm test:oleada:a` |
| [fields/number](fields/number/) | ✅ `min`/`max` | `hasMany` (UI y validación per-ítem) | `pnpm test:oleada:a` |
| [fields/date](fields/date/) | ✅ Casting, ISO 8601 y validación | `admin.date` y picker configurable | `pnpm test:oleada:a` |
| [fields/email](fields/email/) | ✅ | — | `pnpm test:oleada:a` |
| [fields/code](fields/code/) | ✅ | `admin.editorOptions`, resaltado por `admin.language` | `pnpm test:oleada:a` |
| [fields/json](fields/json/) | ✅ | — | `pnpm test:oleada:a` |
| [fields/radio](fields/radio/) | ✅ | `admin.layout` | `pnpm test:oleada:a` |
| [fields/select](fields/select/) | ✅ single + `hasMany` | `isSearchable` (documentado, sin UI) | `pnpm test:oleada:a` |
| [fields/point](fields/point/) | ✅ Con capa geo | — | `pnpm test:geo` |
| [fields/upload](fields/upload/) | ✅ Tipo, persistencia, picker/modal | Tipos requeridos complejos (bloqueados por diseño) | `pnpm test:upload-field*` |
| [fields/relationship](fields/relationship/) | ✅ Simple/polimórfica + picker Admin para collections/globals; hidrata labels ID-only al editar | Cobertura HTTP/UI completa, round-trip PG/Mongo, migración simple→polimórfica | `pnpm test:relationship`, `pnpm test:endpoints` |
| [fields/relationship/relationship-migrations](fields/relationship/relationship-migrations/) | 📐 Propuesta, no implementada | Detección de drift y migración scoped en el Admin | `pnpm db:migrate-hasmany-arrays` (global) |
| [fields/rich-text](fields/rich-text/) | ⚠️ Editor Tiptap + persistencia JSONB + formato ProseMirror | Validación/`required`, MongoDB, `editor.features`, render fuera del Admin, integración con `blocks` | `pnpm test:richtext` |
| [fields/array](fields/array/) | ✅ Fases 1–5 | — | `pnpm test:oleada` |
| [fields/blocks](fields/blocks/) | ⚠️ Núcleo + `blockReferences`/`filterOptions` | Fase 6 (nodo `block` embebido en `richText`), validación manual de la UI | `pnpm test:oleada` |
| [fields/group](fields/group/) | ✅ | — | `pnpm test:oleada` |
| [fields/tabs](fields/tabs/) | ⚠️ Núcleo implementado | UI fina de pestañas | `pnpm test:oleada` |
| [fields/row](fields/row/) | ✅ Transparente a datos | Suma exacta de `width` = 100% (UI fina) | `pnpm test:oleada` |
| [fields/collapsible](fields/collapsible/) | ✅ Transparente a datos | — | `pnpm test:oleada` |
| [fields/ui](fields/ui/) | ⚙️ HTML allowlist y link HTTPS declarativo implementados | QA manual del link en navegador | `pnpm test:fields:option2` |
| [fields/join](fields/join/) | ✅ Local API, tabla Admin y prefill contextual al crear desde Join | Drawer inline (diferido) | `pnpm run test:join-create-prefill`, `pnpm test:joins`, `pnpm run typecheck`, `pnpm run build` |
| [fields/default-fields](fields/default-fields/) | ⚠️ `id`/`createdAt`/`updatedAt`/auth/upload | `deletedAt` (trash) y `_status` (drafts): sin features que las respalden | `pnpm test:local-api` |

### hooks

| Spec | Estado | Pendiente clave | Verificación |
| --- | --- | --- | --- |
| [hooks/overview](hooks/overview/) | ✅ Ejecutor común, `context`, `afterError` raíz | Que las respuestas 403/404 directas también pasen por `afterError` | `pnpm test:hooks`, `pnpm test:context` |
| [hooks/context](hooks/context/) | ✅ Contexto aislado por operación | — | `pnpm test:context` |
| [hooks/collections](hooks/collections/) | ✅ Lifecycle single y bulk, auth hooks | — | `pnpm test:collection-hooks` |
| [hooks/globals](hooks/globals/) | ✅ Lectura y actualización singleton | — | `pnpm test:global-hooks` |
| [hooks/fields](hooks/fields/) | ✅ Hooks por campo en la capa de operaciones, incluido `beforeDuplicate` desde `flexicms.duplicate` | — | `pnpm test:field-hooks` |

### local-api

| Spec | Estado | Pendiente clave | Verificación |
| --- | --- | --- | --- |
| [local-api](local-api/) | ✅ CRUD, `joins`, uploads (`file`/`filePath`, `removeUploadFile`), `duplicate`/`duplicateFromID` y `findDistinct` | i18n, `overrideLock`, `permissions` en `auth`, tipos generados; regresión de field access para `findDistinct` sin fixture activo | `pnpm test:local-api` |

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
| [queries/where-operators](queries/where-operators/) | ✅ 29/29 operadores | — | `pnpm test` |
| [queries/select](queries/select/) | ✅ R1–R22 | `forceSelect` en `Global` (no soportado por el contrato de Payload) | `pnpm test:select` |
| [queries/depth](queries/depth/) | ✅ R1–R12 | — | `pnpm test:local-api` |
| [queries/pagination](queries/pagination/) | ✅ R1–R17 | — | `pnpm test:local-api` |
| [queries/sort](queries/sort/) | ✅ R1–R11 | Verificación live en Mongo | `pnpm test` |
| [queries/geo-operators](queries/geo-operators/) | ✅ `near`/`within`/`intersects` | — | `pnpm test:geo` |
| [queries/geo-nested](queries/geo-nested/) | ⚠️ Implementado; sin integración E2E anidada activa desde que se retiró el fixture `places` | Mongo sin asserts E2E; sin PostGIS para anidados | `pnpm test:geo` cubre geo top-level, no anidado |

### rest-api

| Spec | Estado | Pendiente clave | Verificación |
| --- | --- | --- | --- |
| [rest-api](rest-api/) | ✅ 35/36 (97%) | `locale`/`fallback-locale` (requieren i18n) | `pnpm test:endpoints`, `pnpm test:method-override`, `pnpm test:http` |

### upload

| Spec | Estado | Pendiente clave | Verificación |
| --- | --- | --- | --- |
| [upload](upload/) | ✅ Storage local, Local API/REST multipart, serving protegido, Image Sizes, Admin, prefixes, conformance de adapters y runtime de `disableAccessControl`/`generateURL` | Otros packages cloud y controles para campos complejos | `pnpm test:uploads`, `pnpm test:uploads:prefixes`, `pnpm test:uploads:conformance`, `pnpm test:uploads:public-url`, `pnpm test:uploads:http`, `pnpm test:storage-s3` |
| [upload/filename-urls](upload/filename-urls/) | ✅ URLs de serving y rename | — | `pnpm test:uploads` |
| [upload/storage-adapters](upload/storage-adapters/) | ⚠️ Contrato + adapter local + `@flexicms/storage-s3` (S3/S3-compatible) + suite de conformidad y runtime de `generateURL` opt-in | Otros packages cloud y `put` con `ReadableStream` | `pnpm test:storage-s3`, `pnpm test:uploads:conformance`, `pnpm test:uploads:public-url` |

## Brechas transversales (sin spec propia todavía)

Estas features bloquean requisitos ya marcados como pendientes en varias specs. No tienen aún un `spec.md` propio:

- **i18n / localización** — desbloquea `locale`/`fallback-locale` (REST R17/R18, Local API L12), `localized` en campos, `localesSuffix`, `addLocalesToRequestFromData` con `req.locale` real.
- **Versions** — `readVersions`, `versionsSuffix`, Diff en el Admin.
- **Drafts y trash** — `_status` y `deletedAt` (`fields/default-fields`).
- **Document locks** — `overrideLock` (Local API L13).
- **GraphQL** — citado como fuera de scope en todas las specs.
- **Generación de tipos TypeScript** — Local API L36, `typescriptSchema` (common R9).
