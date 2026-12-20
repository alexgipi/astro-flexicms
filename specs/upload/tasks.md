# Tasks Uploads — FlexiCMS

Checklist para implementar `spec.md`. Ver también `storage-adapters/tasks.md`, `../fields/upload/tasks.md` y `../local-api/tasks.md`.

- **Última actualización:** 2026-12-18
- **Estado:** implementación parcial verificada. Configuración básica, storage local, Local API, parser REST multipart, serving protegido, URLs descriptivas/renombrado, Image Sizes con Sharp opcional, crop de imágenes (drawer Admin + `uploadEdits.crop` Local/REST), Paste URL con fallback server-side seguro, widget de subida estilo Payload, Admin de colección y prefixes están implementados. La cobertura HTTP prueba límites, access control y rutas Astro; REST multipart rechaza `filePath` en create/replace y REST/Local API comparan hooks en create/replace/update regular. El core cubre fallos de DB/storage en create, replace y delete, incluido cleanup fallido tras replace exitoso con log/reintento, keys únicas e idempotencia ante objetos ausentes. También se verifica que uploads opcionales sin archivo admiten create/read/update. La cobertura base está cerrada para el adapter local y las rutas implementadas. `removeUploadFile`/`DELETE /api/{collection}/{id}/file` quitan el binario y metadatos sin eliminar el documento; `hideRemoveFile` oculta quitar y reemplazar un archivo existente sin ocultar las acciones para eliminar documentos. El field referencial ya cuenta con dropzone estilo Payload, picker en drawer con selección conectada (single sin checkboxes/acciones; múltiple con checkboxes, clic selecciona, doble clic deselecciona y sin borrado), Create New/Edit en `FormDrawer` reutilizando `DocForm`, bulk upload `hasMany` estilo Payload (`BulkUploadForm`: Add files, sidebar, navegación, `Add file`, `Edit all`, errores/badges por archivo y guardado conjunto) y drag-and-drop con archivos preseleccionados; `unique` + `hasMany` está restringido en config y sus pruebas Local API, HTTP y de componentes están cerradas. Los prefixes se cierran con `pnpm test:uploads:prefixes` (39/39) y existe una suite de conformidad reutilizable de `UploadStorageAdapter` (`pnpm test:uploads:conformance`, 52/52) que se ejecuta contra storage local y un adapter externo en memoria. El runtime de `disableAccessControl`/`generateURL` está implementado con opt-in explícito y verificado en `pnpm test:uploads:public-url` (`test/core/integration/uploads-public-url-test.int.spec.ts`). El crop y Paste URL se verifican en `pnpm test:uploads:edits` (`test/core/integration/uploads-edits-test.int.spec.ts`); el widget/drawer en `test/astro/ssr/docform.ssr.spec.spec.ts`. Siguen pendientes focal point, los packages cloud oficiales y el QA visual automatizado del navegador.

## Fase 1 — Contrato y configuración (U1/U2)

- [x] Añadir `Collection.upload?: true | UploadConfig` y `FlexiCmsConfig.upload` para límites globales.
- [x] Validar opciones, límites finitos, MIME patterns, prefixes seguros, tamaños de imagen y referencias del adapter.
- [x] Añadir campos gestionados y resolver campos efectivos; proteger `storageKey`/metadatos derivados de entrada del usuario.
- [x] Alinear `filename` editable solo por el flujo de rename con `fields/default-fields/spec.md` y mantener los campos internos fuera del Admin/API.

## Fase 2 — Adapter local y ciclo de vida (U1/U4)

- [x] Implementar almacenamiento local seguro, resolución de directorio, generación de keys y CRUD de objeto.
- [x] Implementar normalización de filename, detección de contenido/MIME, metadata y validación antes de persistir.
- [x] Implementar create, replace y delete con orden seguro, cleanup idempotente y logging de objetos huérfanos.
- [x] Añadir tests básicos de filename/traversal, MIME, límite de archivo y lifecycle Local API create/replace/delete.
- [x] Tests de composición/backward compatibility de prefixes (`pnpm test:uploads:prefixes`, 39/39): matriz de `resolveUploadPrefix` (documento ya dentro del prefijo de colección, anidado, `useCompositePrefixes`), normalización NFKC/saneado y rechazos (absoluta, backslash, NUL, traversal), `createUploadKey` sin identidad por filename, inyección condicional de la columna `prefix`, variantes bajo prefijo, rechazo de traversal en create y backward compatibility (los paths persistidos se leen/sirven/reemplazan/borran aunque cambie `upload.prefix`; el reemplazo escribe bajo el prefijo vigente y limpia el anterior). Se cubren además collisions (keys distintas para el mismo filename), retry tras fallos de limpieza, fallo de create DB con cleanup, fallos de `put`/`db.update` en replace, fallo de delete DB sin tocar storage, fallo de cleanup tras replace y fallo de delete de variante con log/reintento.
- [x] Suite de conformidad reutilizable de `UploadStorageAdapter` (`pnpm test:uploads:conformance`, 52/52) ejecutada contra storage local y un adapter externo en memoria: store/read/serving, bytes y `contentType`, `storageKey` no expuesto, respeto del prefijo, replace con limpieza del objeto anterior, `removeUploadFile`, borrado en cascada, idempotencia ante objetos ausentes, guarda de adapter ajeno (migración) y contrato de `generateURL` (estable, no vacío, referenciando el objeto, y consumido en runtime solo con `disableAccessControl: true`).

## Fase 3 — Local API (U3/U4; `local-api/spec.md`)

- [x] Añadir `file` y `filePath` mutuamente excluyentes a `CreateOptions` y `UpdateOptions`.
- [x] Admitir `filePath` solo en runtimes Node; preservar el comportamiento sin archivo en update.
- [x] Rechazar archivos en colecciones sin uploads y reemplazos en update multi-doc.
- [x] Ejecutar hooks, access, required y validación con la misma operación CRUD.
- [x] Añadir pruebas core de create/update/delete, `filePath`, validación, rename sin operaciones de storage y metadatos/URL.
- [x] Verificar el orden/resultado de `beforeOperation`, `beforeValidate`, `beforeChange` y `afterChange` para create/replace con archivo tanto por REST como Local API.
- [x] Verificar que un error de `beforeChange` en reemplazo por ambas vías no modifica el documento ni crea objetos nuevos.
- [ ] Añadir pruebas de otros hooks, transacciones y más casos de fallos de DB, además de ampliar paridad Local API ↔ REST a otros escenarios.

## Fase 4 — REST multipart (U3/U5)

- [x] Parsear un `file` y `_payload` JSON en las rutas estándar de create/update.
- [x] Delegar las operaciones en Local API; conservar status/envelope REST existentes.
- [x] Aplicar límites de request, archivo, fields y MIME antes de la escritura; cancelar/limpiar en errores.
- [x] Añadir tests del parser multipart para `file` + `_payload`, duplicados y payload ausente.
- [x] Añadir tests HTTP REST contra Astro para multipart create, forma de respuesta, PATCH multipart de reemplazo, rename JSON y errores de payload inválido/ausente, archivo duplicado, archivo requerido y archivo enviado a colección sin uploads.
- [x] Verificar 403 al crear sin permisos, 413 por tamaño de campo vía HTTP y 413 al enviar un body realmente sobredimensionado a través del dispatcher HTTP Astro.
- [x] Confirmar por HTTP que `filePath` dentro de `_payload` se rechaza en create y replace, y ampliar la paridad de hooks REST/Local API a updates regulares.

## Fase 5 — Serving protegido (U6)

- [x] Implementar las rutas legacy y descriptiva; localizar por ID y comprobar `read` antes de servir o redirigir.
- [x] Emitir `Content-Type`, longitud cuando exista, disposición segura y respuestas para objeto/documento inexistente.
- [x] Probar serving público/privado, `404`, `308` y renombrado con el handler compartido.
- [x] Probar por HTTP Astro las rutas legacy/descriptiva, contenido y MIME servidos, rename con redirect `308` e ID inexistente `404`.
- [x] Probar por HTTP a través del dispatcher Astro la denegación `read` en las rutas legacy y descriptiva; un filename obsoleto también debe devolver 403 sin `Location`.
- [x] Implementar el runtime de `disableAccessControl`/`generateURL` (U6.3): URL externa solo con opt-in explícito y adapter que declara `generateURL` (sync o async), en el original y en cada variante, con cache por clave dentro de una lectura; el proxy valida el access `read` y responde `302` a la URL externa o `308` si el filename no es el canónico, con `Cache-Control: no-store`; sin opt-in, o sin `generateURL` (storage local), la URL pública sigue siendo la ruta proxy. Verificado en `test/core/integration/uploads-public-url-test.int.spec.ts` (`pnpm test:uploads:public-url`): URL externa en create/findByID/variantes, `generateURL` async, redirects `302`/`308`, `403` previo al redirect con `read` denegado, fallback proxy y `adminThumbnail` con y sin opt-in.
- [ ] Añadir pruebas de errores de adapter remoto.

## Fase 5.1 — URLs descriptivas y renombrado (`filename-urls/spec.md`)

- [x] Generar `url` con el filename actual y conservar el endpoint legacy sin filename.
- [x] Añadir serving por ID + filename y `308` a la ruta canónica si el filename no coincide, respetando access control antes de redirigir.
- [x] Permitir renombrar `filename` por Local API, REST y Admin sin modificar `id`, `storageKey` ni los objetos físicos.
- [x] Añadir tests de URLs canónicas, mismatch/redirect, filename antiguo, permisos y rename sin operaciones de storage.

## Fase 6 — Image sizes y Admin (U7)

- [x] Integrar Sharp como dependencia opcional; generar dimensiones originales y variantes con `fit` configurable (`cover`, `contain`, `fill`, `inside`, `outside`) y error claro si se piden transformaciones sin Sharp.
- [x] Generar URL descriptiva del original y URLs servibles de variantes; resolver `adminThumbnail` por nombre o callback server-side.
- [x] UI Admin básica de archivo, preview del archivo persistido/seleccionado, rename y reemplazo.
- [x] `bulkUpload` crea un documento por archivo usando el mismo endpoint/pipeline.
- [x] Implementar `removeUploadFile` y `DELETE /api/{collection}/{id}/file`: quita el binario/metadatos y conserva el documento; usa access/hooks de update y cleanup seguro después de persistir. `hideRemoveFile` oculta la X y el selector `Reemplazar archivo` cuando ya hay un archivo, sin ocultar acciones para eliminar el documento en DocForm/tabla/tarjetas/lote; si no hay archivo, el selector permanece visible. Verificado por Local API, HTTP y compilación SSR.
- [x] Implementar `fields/upload`: dropzone estilo Payload, picker de existentes en drawer a la derecha reutilizando `CollectionView` (List/Grid, búsqueda, columnas, paginación, selección conectada y sin acciones de borrado), Create New/Edit en `FormDrawer` reutilizando `DocForm`, bulk upload `hasMany` (`BulkUploadForm`: Add files, sidebar, navegación, `Add file`, `Edit all`, errores/badges por archivo y guardado conjunto), drag-and-drop con archivos preseleccionados, `filterOptions`, populate, preview y validación. Ver `../fields/upload/tasks.md`.
- [x] Delegar los campos requeridos (incluidos complejos) en el `DocForm`/bulk manager normal de la colección destino; el endpoint conserva `createFields` como contrato HTTP.
- [x] Añadir pruebas HTTP del endpoint de opciones (incluida paginación) y del ciclo Local API → referencia → quitar referencia sin borrar el documento upload.
- [x] Cubrir el picker/drawers sin navegador: `test/upload/upload-field-http.int.spec.ts` para endpoint de opciones, `createFields`, paginación, `access.create`, hooks, `filterOptions`, previews, `related-form` upload y serving con `?size=`; `test/astro/ssr/upload-field-component-check.spec.ts` compila `UploadReferenceField`/`UploadPickerDrawer`/`BulkUploadForm` con `svelte/compiler` y verifica el contrato de drawers, picker y bulk manager.
- [x] Widget de subida estilo Payload en el formulario de colección upload (`UploadFieldWidget.svelte`): dropzone con Select a file/Paste URL/drag-and-drop, estado Paste URL con Add file/cancelar, estado de archivo seleccionado con filename editable + Edit Image + quitar, y tarjeta publicada con thumbnail, link al original, copiar URL con tooltip, metadatos `filesize - widthxheight - mimeType`, Edit Image y quitar; respeta `displayPreview`, `hideFileInputOnCreate`, `hideRemoveFile`, `bulkUpload`, `mimeTypes` y access.
- [x] Drawer de recorte a la derecha (`UploadCropDrawer.svelte`) con selección interactiva (mover, redimensionar con 8 handles, dibujar nueva área), overlay, Width/Height en px, Reset, Cancel y Apply Changes; crop pendiente enviado como `?uploadEdits=` en save y aplicado en servidor con Sharp antes de generar variantes, tanto con archivo nuevo (create/replace) como sobre el binario existente sin archivo nuevo (reemplazo + limpieza del objeto previo), con validaciones y opción `upload.crop`.
- [x] Paste URL: descarga client-side con fallback al endpoint autenticado `GET /api/admin/upload/paste-url`, access create/update, `upload.pasteURL` (`false` o allowlist), bloqueo SSRF de hosts privados/loopback/redirects, timeout y límites MIME/tamaño; pruebas en `test/core/integration/uploads-edits-test.int.spec.ts` (`pnpm test:uploads:edits`).

## Fase 7 — Verificación global

- [x] Añadir `test/core/integration/uploads-test.int.spec.ts` y el comando `pnpm test:uploads` para core Local API/storage/parser, image sizes, metadata, serving y limpieza de variantes.
- [x] Añadir `test/upload/uploads-http-test.int.spec.ts` y `pnpm test:uploads:http` para cubrir las rutas Astro de REST/upload, permisos de escritura, límites, serving y rename.
- [x] Cubrir fallos parciales de storage/DB, lifecycle y paridad de hooks del core local. Los tests verifican fallo de create en DB con cleanup, fallos de `put`/`db.update` al reemplazar, fallo de delete DB sin tocar storage, fallo de cleanup del objeto anterior tras replace exitoso con log/reintento, fallo de delete de objeto con log/reintento, keys únicas e idempotencia cuando un objeto ya no existe. REST y Local API se comparan para hooks en create/replace y update regular; un `beforeChange` fallido no altera documento ni storage. El body sobredimensionado y la denegación `read` se prueban por el dispatcher HTTP Astro. La conformidad con proveedores externos queda en la fase de adapters.
- [x] Verificar que documentos de una colección upload creados sin archivo mantienen lecturas y updates regulares.
- [x] `pnpm test:uploads`, `pnpm test:uploads:http`, `pnpm typecheck` y `pnpm build` pasan; `scripts/ssr-check-docform.ts` verifica `hideRemoveFile` y `test/astro/ssr/ssr-check-collection-view.spec.ts` verifica que borrar documentos sea independiente.
- [x] `test/core/unit/upload-field-config.unit.spec.ts` verifica targets/configuración/serialización; `test/core/unit/upload-field-runtime.unit.spec.ts` verifica casting, validación básica y populate con read denegado; `test/core/integration/upload-field-local-api.int.spec.ts` y `test/upload/upload-field-http.int.spec.ts` cubren el pipeline Local API y el endpoint de opciones/create multipart.
- [x] Prefijos y runtime de `disableAccessControl`/`generateURL` cerrados (`pnpm test:uploads:prefixes`, `pnpm test:uploads:public-url`).
- [ ] Packages cloud oficiales con sus propias pruebas de conformidad por proveedor; el contrato ya dispone de suite reutilizable.
