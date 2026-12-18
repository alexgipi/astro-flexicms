# Plan Versions, Drafts y Autosave — FlexiCMS

Brechas frente al contrato de `spec.md` y enfoque propuesto. La fuente de progreso se mantiene en `specs/README.md`.

- **Última actualización:** 2026-12-18 (`_status` oculto del formulario Admin como en Payload; antes, corrección del status localizado en el Admin: Changed / Currently Published / Document status)
- **Estado:** ⚠️ Paridad del ciclo Autosave→Publish→Autosave y `schedulePublish` cableado (V4.11) con `waitUntil`, task interno ejecutado por el worker y UI/endpoint en el Admin, cubierto por `test/versions/schedule-publish.int.spec.ts`, `test/astro/ssr/schedule-publish-admin.spec.ts` y `test/jobs-queue/rest.int.spec.ts`. Corrección 2026-12-18: el `_status` inyectado lleva `admin.components.Field = false` (sin `position: 'sidebar'`), por lo que no se renderiza como campo editable; el estado se gestiona con la cabecera y las acciones publish/draft/unpublish (`packages/core/src/versions/status.ts`, `packages/core/src/admin/field-access.ts`, `test/versions/versions-config-test.int.spec.ts`, `test/core/unit/field-access.unit.spec.ts`). `pnpm test:versions` 15/15, `pnpm test:jobs` en verde (124 memory + 12 live, ver `../README.md`), typecheck y build pasan; `pnpm test:ssr` en verde (154 passed, 3 skipped). Pendiente: Mongo live/conformance, HTTP específico de Versions, QA visual/teclado y carreras cross-tab/multiwriter; `localizeStatus` retirado en `configuration/localization/` F4. Corrección 2026-12-15: `isPublishedForLocale`/`statusFromCookie` resuelven el `_status` localizado (fila + snapshots) en las vistas Admin, restaurando `Changed`, `Currently Published` y `Document status` (`test/core/integration/localization-status.int.spec.ts`, `test/astro/ssr/versions-admin-test.spec.ts`). GraphQL queda diferido.

## Estado actual

- `src/lib/versions/config.ts`, `status.ts` y `store.ts` implementan defaults, `_status`, stores/snapshots, atribución y retención; las operaciones de create/update/global guardan historial.
- Mongo y PostgreSQL implementan stores dedicados; PostgreSQL añade `versionsSuffix` y transacciona documento + snapshot cuando la operación usa el adapter transaccional. Live check PG: `pnpm test:versions:adapter`; Mongo live queda sin entorno de conformidad.
- `src/lib/versions/operations.ts`, `src/lib/local-api/` y `src/pages/api/**/versions*` implementan las seis operaciones Local API, rutas REST, `readVersions`, paginación y restore.
- Drafts/Autosave atraviesan CRUD Local/REST, conservan el principal en edits draft, inyectan `_status` y reutilizan un autosave solo mientras su `autosaveBaseVersionId` coincide con la versión no-autosave que inició el ciclo. Publicar conserva el autosave anterior y una edición posterior crea otro ciclo. El Admin expone acciones/debounce en `DocForm`/`GlobalView`; un payload autosave fallido no se reintenta hasta que cambie el contenido, y errores de validación manuales aparecen junto al campo afectado. El botón Crear del listado crea el draft por POST y abre directamente el editor para colecciones no-upload, mientras `/admin/c/{collection}/create` mantiene el flujo de prefills/fallback. Índices string `unique` ignoran `''` para permitir borradores incompletos, manteniendo unicidad de valores no vacíos.
- El Admin tiene listas SSR para collections/globals con badges de estado combinables y referencia publicada disponible durante la edición draft, además de `VersionDiff.svelte`; comparador estructural y adapter line-mode viven en `src/lib/versions/compare.ts` y `line-diff.ts`.
- Dependencias: `schedulePublish` ya tiene el worker operativo (`../jobs-queue/` F1–F4 de `queues/` y `schedules/`) y su cableado está cerrado: task interno `schedulePublish` (`versions/scheduled-publish.ts`, resuelto por `jobs/registry.ts`), `flexicms.jobs.schedulePublish()` con `waitUntil`, endpoint `POST /api/flexicms-jobs/schedule-publish` y controles en `DocForm`/`GlobalView`. ~~`localizeStatus`~~ retirado en `configuration/localization/` F4. Persisten riesgos de autosave concurrente, restore de uploads por snapshot referencial y QA visual/teclado.

## Brechas frente al contrato

| # | Brecha | Requisitos | Dependencia/estado |
|---|---|---|---|
| G1 | Config/version schema y snapshots | V1–V2 | ✅ Implementado en Mongo/PostgreSQL; verificación live pendiente en Mongo |
| G2 | `readVersions` y operaciones de Local API | V3 | ✅ Implementado y cubierto por `test/core/integration/versions-api-test.int.spec.ts` |
| G3 | Rutas REST y query params `draft`/`autosave` | V3/V5 | ✅ Rutas delegan en Local API; falta suite HTTP específica de Versions |
| G4 | Drafts, `_status`, publish/unpublish/revert | V4 | ✅ Implementado en collection/global; Changed y revert reaccionan al primer autosave posterior a publicar, también con `_status` localizado (locale activo del Admin); `_status` registrado en `fields/default-fields`; `_status` inyectado con `admin.components.Field = false` (no se pinta como campo del formulario) |
| G5 | Autosave y reutilización de versión | V5–V6 | ✅ Debounce/UI, reuso por ciclo, nuevo ciclo tras publicar y contención de reintentos idénticos tras error; falta test de carreras cross-tab/multiwriter |
| G6 | Tabla, JSON diff, selector y restore en Admin | V7–V8 | ✅ SSR + Svelte, badges combinables y `Currently Published`/`Document status` correctos con `_status` localizado; falta QA visual/teclado en navegador |
| G7 | Publicación programada | V1.7/V4.11 | ✅ Cableado: job con `waitUntil`, task interno ejecutado por el worker, UI y endpoint; `test/versions/schedule-publish.int.spec.ts` |
| G8 | ~~Status localizado~~ (opción retirada) | V1.6 | ✅ Sustituido por `../configuration/localization/` F4 (localización automática del `_status`); no depende de i18n de interfaz |
| G9 | GraphQL | V9 | Diferido fuera del alcance del proyecto |

## Enfoque

1. **Config y modelo**: validar `versions` en Collection/Global; definir la persistencia del envelope/snapshot, retención y configuración `versionsSuffix` sin acoplar Local API a un adapter.
2. **Version store y operaciones**: implementar almacenamiento/queries para snapshots completos y operaciones Local API (find/list/by ID/restore) de collection y global; aplicar `readVersions` sobre el almacén de versiones además del update requerido por restore.
3. **Draft API**: propagar `draft` a create/update/find/findByID/global; generar `_status` solo cuando Drafts está activado; preservar el documento principal publicado para edits draft y, cuando el documento nunca se publicó, reflejar los datos en la fila base para que la búsqueda sin `draft` los encuentre; respetar excepciones de primer create/publicación según V4. Implementar API de lectura sin asumir que `draft` es una barrera de seguridad.
4. **REST**: añadir rutas `/versions` y parámetros `draft`/`autosave` como adaptador HTTP del mismo pipeline Local API. Verificar forms de respuesta y errors existentes.
5. **Autosave**: admitir `autosave` en updates; reutilizar el registro solo dentro del ciclo identificado por su `autosaveBaseVersionId`, abrir un ciclo nuevo al crear otra versión no-autosave y conservar los snapshots anteriores. Cablear debounce/status en `DocForm` y `GlobalView`, incluyendo cancelación/errores para evitar marcar guardados fallidos.
6. **Admin de versiones**: listado/count/status; derivar Current Draft desde el ciclo autosave vigente y combinar badges de tipo/estado. Mantener la publicación vigente y su referencia de revert visibles después de guardar cambios draft. Pantalla interactiva implementada en Svelte (la página Astro solo carga/autorizada datos SSR); comparador estructural TS como autoridad de paths modificados y `diff-match-patch-es` en line mode solo para alinear el JSON completo. `Modified only` usa proyección estructural, no oculta a ciegas todos los tokens iguales. Dos `<pre>` sincronizados y restore autorizado; no interpolar contenido con `innerHTML`/`{@html}`.
7. **Jobs/localización**: `schedulePublish` se declara operativo con el sistema de jobs de `../jobs-queue/`: el encolado evalúa `jobs.access.queue`, el worker despacha con `jobs.access.run` y el task aplica `_status` con `overrideAccess: true`. ~~localizeStatus~~ retirado en `configuration/localization/` F4 (localización automática del `_status`). GraphQL permanece diferido.
8. **Verificación**: pruebas de snapshots/retención por adapter, acceso y semánticas API, publicación/drafts/autosave, diff/restore y flujos SSR/cliente del Admin.

## Riesgos y decisiones abiertas para implementación

- **Atomicidad**: primary + snapshot + retención usan `DatabaseAdapter.transaction` cuando existe; Mongo no ofrece transacción desde esta abstracción y queda degradado a escrituras secuenciales.
- **Concurrent autosave**: `X-FlexiCMS-Autosave-Revision` descarta snapshots obsoletos dentro de una instancia Admin; cross-tab/multiwriter con relojes de cliente distintos requiere más conformance.
- **Restore y side effects**: restore debe pasar por los controles de update/hooks apropiados, manteniendo el historial y evitando repetir procesos externos de forma inesperada.
- **Archivos upload**: el snapshot conserva la referencia; no copia el binario. Draft replacement con `file`/`filePath` se rechaza con 400 por ahora; restore metadata requiere conformance con storage/adapters.
- **Version retention**: definir retención y recorte concurrente con writes/restore sin borrar la versión activa antes de que la operación termine.
- **Diff**: comparación estructural debe distinguir `null` de clave ausente, escapar claves JSON, soportar objetos/arrays y no renderizar contenido como HTML.
- **Access**: una lista de versiones no debe filtrar existencia/contador de documentos no legibles; restore necesita acceso a la versión y al documento destino.
- **Jobs y localización**: `schedulePublish` se marcó completo con la dependencia real (`../jobs-queue/`); `localizeStatus` fue retirado en `configuration/localization/` F4 y ya no es dependencia.

## Orden sugerido

1. F1 — Config, tipos y contrato de persistencia (V1–V2).
2. F2 — Almacén de versiones y Local API (V2–V3).
3. F3 — REST y parámetros `draft`/`autosave` (V3/V5).
4. F4 — Drafts, `_status`, publicar/despublicar/revert (V4).
5. F5 — Autosave API + UI (V5–V6).
6. F6 — Listado de versiones, JSON diff y restore en Admin (V7–V8).
7. F7 — Adaptadores, access, regresiones y documentación de cierre.
8. F8 — ✅ `schedulePublish` cableado al disponer de jobs; ~~`localizeStatus`~~ retirado en `configuration/localization/` F4. GraphQL no se planifica en esta spec.
