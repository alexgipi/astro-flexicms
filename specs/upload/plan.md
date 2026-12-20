# Plan Uploads — FlexiCMS

Análisis de la implementación actual y enfoque para implementar `spec.md`.

- **Última actualización:** 2026-12-18
- **Estado:** implementación parcial verificada. Configuración básica, storage local, Local API, parser REST multipart, serving protegido, URLs descriptivas/renombrado, Image Sizes con Sharp opcional, crop de imágenes (drawer Admin + `uploadEdits.crop` Local/REST), Paste URL con fallback server-side seguro, widget de subida estilo Payload, Admin de colección y prefixes están implementados. La cobertura HTTP prueba límites, access control y rutas Astro; REST multipart rechaza `filePath` en create/replace y REST/Local API comparan hooks en create/replace/update regular. El core cubre fallos de DB/storage en create, replace y delete, incluido cleanup fallido tras replace exitoso con log/reintento, keys únicas e idempotencia ante objetos ausentes. También se verifica que uploads opcionales sin archivo admiten create/read/update. La cobertura base está cerrada para el adapter local y las rutas implementadas. `removeUploadFile`/`DELETE /api/{collection}/{id}/file` quitan el binario y metadatos sin eliminar el documento; `hideRemoveFile` oculta quitar y reemplazar un archivo existente sin ocultar las acciones para eliminar documentos. El field referencial ya cuenta con dropzone estilo Payload, picker en drawer con selección conectada (single/multiple, doble clic deselecciona, sin borrado), Create New/Edit en `FormDrawer` reutilizando `DocForm`, bulk upload `hasMany` estilo Payload (`BulkUploadForm`) y drag-and-drop con archivos preseleccionados; `unique` + `hasMany` está restringido en config y sus pruebas Local API, HTTP y de componentes están cerradas. Los prefixes se cierran con `pnpm test:uploads:prefixes` (39/39) y existe una suite de conformidad reutilizable de `UploadStorageAdapter` (`pnpm test:uploads:conformance`, 52/52) que se ejecuta contra storage local y un adapter externo en memoria. El runtime de `disableAccessControl`/`generateURL` está implementado con opt-in explícito y verificado en `pnpm test:uploads:public-url` (`test/core/integration/uploads-public-url-test.int.spec.ts`). El crop y Paste URL se verifican en `pnpm test:uploads:edits` (`test/core/integration/uploads-edits-test.int.spec.ts`); el widget/drawer en `test/astro/ssr/docform.ssr.spec.spec.ts`. Siguen pendientes focal point, los packages cloud oficiales y el QA visual automatizado del navegador.

> **Actualización:** los prefixes (U2.7/U4.4) dejaron de ser brecha — `normalizeUploadPrefix`/`resolveUploadPrefix`/`createUploadKey` en `src/lib/uploads/storage.ts`, columna `prefix` inyectada solo cuando hay prefixes configurados (`injectUploadFields`) y composición en `storeUpload` (`src/lib/uploads/runtime.ts`). La cobertura incluye la matriz de composición (parity con `docs/upload/storage-adapters.md`), los rechazos de traversal/rutas absolutas y el backward compatibility de los paths persistidos. Verificación en `test/core/integration/uploads-prefixes-test.int.spec.ts`.

> **Actualización:** la conformidad de adapters tiene suite reutilizable: `scripts/lib/upload-conformance.ts` expone `runUploadConformance(fixture)` y se ejecuta en `test/core/integration/uploads-conformance-test.int.spec.ts` contra el storage local y un `UploadStorageAdapter` en memoria, lo que permite que un package cloud futuro valide su contrato sin duplicar la matriz. No cubre faults específicos de cada proveedor.

> **Actualización:** el runtime de `disableAccessControl`/`generateURL` dejó de ser brecha. `externalURLAdapter`/`externalUploadURL` en `src/lib/uploads/runtime.ts` solo devuelven adapter con `disableAccessControl === true` explícito y `generateURL` implementado; `uploadURL`/`addUploadURL` son async (la firma del contrato admite `Promise<string>`) y resuelven original y variantes con un cache por clave. `src/lib/uploads/endpoint.ts` valida el access `read` y responde `302`/`308` hacia la URL externa. Sin opt-in se conserva la ruta proxy. Verificación en `test/core/integration/uploads-public-url-test.int.spec.ts`.

## Estado actual

- El sistema de colección `upload: true | UploadConfig`, sus metadatos y la implementación base del field referencial `type: 'upload'` están implementados. El field muestra dropzone estilo Payload, selecciona uploads existentes en un drawer con el listado de la colección y selección conectada, muestra directamente el objeto populado si está disponible, abre `Create New`/`Edit` en el `FormDrawer` normal o en el bulk manager `hasMany` (sidebar, navegación, `Add file`, `Edit all`, errores por archivo y guardado conjunto) y soporta drag-and-drop con archivos preseleccionados.
- `FlexiCms.create`/`update` aceptan `file` y `filePath`; el almacenamiento local y la limpieza del ciclo de vida están integrados con la Local API.
- REST admite multipart `file` + `_payload` en las rutas estándar y delega create/update en la Local API. `test/upload/uploads-http-test.int.spec.ts` verifica por HTTP create, reemplazo, rename, forma de respuesta, errores de parser y límites, rechaza `filePath` en create/replace y compara hooks también en updates regulares.
- El serving protegido conserva `GET /api/{collection}/{id}/file` y añade la ruta descriptiva por ID + filename, canonicalizada con `308`; el test HTTP verifica ambas rutas, redirect, 404 y denegación `read` por dispatcher con una colección privada fixture, incluyendo que filename obsoleto no revele `Location`. Faltan casos de error de adapters.
- El tipo público `UploadStorageAdapter` ya existe en `src/lib/flexi/types.ts`. El adapter local está en core; no existen paquetes `@flexicms/storage-*` en `packages/`.

## Brechas

| # | Brecha | Requisitos | Impacto |
| --- | --- | --- | --- |
| G3 | Cerrada — el field referencial captura los campos requeridos con control compatible, bloquea los tipos complejos, restringe `unique` + `hasMany` y tiene pruebas Local API, HTTP y de componentes | field spec | — |
| G4 | Los adapters externos no están implementados; el runtime de `generateURL` ya se consume con opt-in explícito (`disableAccessControl: true`). El contrato tiene suite de conformidad reutilizable (`scripts/lib/upload-conformance.ts`) | storage-adapters spec | Solo está disponible el storage local del core |

## Enfoque por capas

1. **Implementado — Contrato y tipos:** `UploadConfig`, límites globales, `UploadFileInput` y `UploadStorageAdapter` están definidos/exportados; la config upload valida opciones y campos gestionados.
2. **Implementado — Storage y lifecycle:** storage local, keys independientes del filename, normalización y operaciones de objeto están integrados. Las variantes se persisten por objeto. Se prueban collisions por filename, fallos de create/update/delete en DB y storage, cleanup después de replace con fallo, logs y retry de objetos huérfanos e idempotencia ante objetos ausentes. Los prefixes quedan cerrados con `test/core/integration/uploads-prefixes-test.int.spec.ts`: matriz de composición, normalización/rechazos, columna `prefix` condicional, variantes bajo prefijo y backward compatibility de los paths persistidos.
3. **Implementado — Local API:** `file`/`filePath`, validación, hooks/access y ciclo de vida de create/update/delete están integrados. Se prueba paridad de hooks en create/replace y update regular, y que un error en `beforeChange` no almacena el nuevo archivo. La spec no incluye transacción distribuida; puede ampliarse cobertura de otros escenarios de hooks.
4. **Implementado parcialmente — REST multipart:** parsea `file` + `_payload`, rechaza `filePath` en el payload, limita el body antes de `Request.formData()` y delega en Local API. Un body que supera realmente el límite se prueba por el dispatcher HTTP; se compara la paridad de hooks en create/replace y update regular, incluyendo el fallo de `beforeChange`. Sigue materializando los bytes en memoria; pueden añadirse más escenarios de paridad.
5. **Implementado — Serving/access:** rutas legacy, descriptiva y de variantes, búsqueda por ID, access `read` y redirect `308` hacia el filename actual. Con `disableAccessControl: true` el proxy responde `302`/`308` hacia la URL externa tras validar el access `read`, en lugar de servir bytes. Los tests HTTP prueban serving legacy/descriptivo y read denegado por dispatcher sin redirect ante filename obsoleto; `pnpm test:uploads:public-url` cubre el redirect externo, el opt-in y el fallback proxy; faltan pruebas HTTP de variantes y errores de adapters.
6. **Pendiente — Adapters externos:** crear paquetes conforme a `storage-adapters/spec.md`; el tipo del contrato, su consumo en runtime y el adapter local ya existen.
7. **Implementado — Admin y field:** widget de subida estilo Payload (`UploadFieldWidget.svelte`) con dropzone, Paste URL, archivo seleccionado (rename inline) y tarjeta publicada (thumbnail, link, copiar URL, metadatos, Edit Image, quitar); drawer de crop a la derecha (`UploadCropDrawer.svelte`) con selección interactiva y Width/Height, y soporte de `uploadEdits.crop` en Local API/REST que recorta con Sharp antes de variantes (archivo nuevo o existente). Paste URL usa fallback server-side autenticado y SSRF-safe. `removeUploadFile` quita el archivo manteniendo el documento; `hideRemoveFile` oculta quitar/reemplazar un archivo existente, pero permite seleccionar uno si el documento aún no tiene. Las acciones para eliminar documentos siguen independientes. El field `upload` tiene dropzone estilo Payload, picker en drawer reutilizando `CollectionView` con selección conectada y sin acciones de borrado, Create New/Edit en `FormDrawer`/`DocForm`, bulk upload `hasMany` estilo Payload (`BulkUploadForm`), drag-and-drop con archivos preseleccionados, preview inmediato del objeto disponible y tarjeta con editar/quitar. Verificación: `test/core/integration/uploads-edits-test.int.spec.ts`, `test/astro/ssr/docform.ssr.spec.spec.ts`, `test/astro/ssr/upload-field-component-check.spec.ts`, `test:upload-field:local-api`, `test:upload-field:http`.
8. **Implementado para el adapter local — Verificación ampliada:** hay tests core y pruebas HTTP contra Astro para las rutas de upload/serving. Un body real que supera el límite y read access denegado, incluido un filename obsoleto sin revelar `Location`, se prueban a través del dispatcher HTTP. La matriz core cubre fallos parciales de DB/storage, cleanup/retry e idempotencia; errores de proveedores externos quedan para G4.

## Orden sugerido

1. Completado — cobertura base REST HTTP/access y fallos parciales de DB/storage para el adapter local.
2. Completado — field referencial según `../fields/upload/`: campos requeridos con control compatible en `_payload`, bloqueo de tipos complejos, `unique` + `hasMany` restringido y pruebas del endpoint de opciones, create multipart y Local API. El picker/populate y la subida base por create normal ya están implementados.
3. Completado — prefixes (composición, normalización y backward compatibility) con `pnpm test:uploads:prefixes` y suite de conformidad de adapters con `pnpm test:uploads:conformance`.
4. Completado — uso runtime de `generateURL` con opt-in explícito (`pnpm test:uploads:public-url`).
5. Pendiente — implementar adapters externos y sus pruebas de conformidad propias según `storage-adapters/plan.md` (G4).

## Riesgos

- **Memoria/request buffering:** el parser limita el body antes de llamar `Request.formData()`, pero materializa el body limitado y el archivo como `Uint8Array`; no es streaming y puede consumir memoria hasta el límite configurado.
- **Atomicidad DB/object store:** no hay transacción distribuida; usar orden seguro, limpieza idempotente y registrar objetos huérfanos.
- **Access control:** no devolver URL pública por defecto; siempre revisar `read` al servir por proxy.
- **Node vs runtimes edge:** `filePath` es solo para entornos Node. El contrato de adapter debe permitir fuentes byte/stream para adapters edge.
- **Compatibilidad del field:** `relationTo` polimórfico/`hasMany` modifica formas persistidas y debe quedar alineado con common y relationship.

## Verificación

Los comandos `pnpm test:uploads`, `pnpm test:uploads:http`, `pnpm typecheck` y `pnpm build` figuran como ejecutados y passing en `tasks.md`.

La cobertura registrada para el adapter local incluye create/reemplazo multipart, rechazo de `filePath`, errores del parser, límites, respuestas, serving, permisos, paridad de hooks en create/replace/update regular y fallos core de DB/storage con cleanup/reintento. También incluye `hideRemoveFile`, `removeUploadFile`, el comportamiento de documentos sin archivo, Image Sizes y `adminThumbnail`; consultar `tasks.md` para el detalle.

El field referencial se verifica con `pnpm test:upload-field` (config, runtime y componentes), `pnpm test:upload-field:local-api` y `pnpm test:upload-field:http` (requiere el dev server).

Los prefixes se verifican con `pnpm test:uploads:prefixes` (39/39) y la conformidad de adapters con `pnpm test:uploads:conformance` (52/52, storage local y adapter externo en memoria). El runtime de URL pública se verifica con `pnpm test:uploads:public-url` (`test/core/integration/uploads-public-url-test.int.spec.ts`). El crop de create/update y el Paste URL (normalización, allowlist, SSRF, redirects y límites) se verifican con `pnpm test:uploads:edits` (`test/core/integration/uploads-edits-test.int.spec.ts`). Los cuatro comandos se incluyen en `pnpm test:uploads`.

Pendiente:

- Ampliar la paridad de hooks/escenarios Local API y probar errores/faults propios de adapters externos.
- Añadir typecheck/tests por paquete cuando se implementen adapters externos.
