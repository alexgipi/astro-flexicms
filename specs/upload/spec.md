# Spec Uploads — FlexiCMS

- **Referencia:** `docs/upload/overview.md` (Payload), adaptada a la arquitectura Astro de FlexiCMS.
- **Ámbito:** habilitar uploads en colecciones, procesar y persistir archivos, metadatos, acceso y serving; integración común con Local API y REST.
- **Última actualización:** 2026-12-18
- **Estado:** implementación funcional amplia, con pendientes de integración y opciones avanzadas. Están implementados el storage local, Local API/REST multipart, serving protegido y variantes, URLs descriptivas/rename, Image Sizes con Sharp opcional, `adminThumbnail`, crop de imágenes en servidor y Admin (drawer de recorte), Paste URL con fallback server-side seguro (allowlist/SSRF) y el widget de subida estilo Payload en la colección Media. El field referencial `type: 'upload'` cuenta con dropzone estilo Payload, picker de existentes en drawer reutilizando `CollectionView` (single/multiple con selección conectada, clic selecciona y doble clic deselecciona, sin acciones de borrado), Create New/Edit en `FormDrawer` reutilizando `DocForm`, bulk upload `hasMany` estilo Payload (`BulkUploadForm`: Add files, sidebar, navegación, `Add file`, `Edit all`, errores/badges por archivo y guardado conjunto) y drag-and-drop con archivos preseleccionados. `unique` con `hasMany` se rechaza en config. Los prefixes (U2.7/U4.4) están implementados y verificados, y existe una suite de conformidad reutilizable para `UploadStorageAdapter` ejecutada contra storage local y un adapter externo. Quedan pendientes el focal point, los controles complejos, pruebas de integración visuales y los packages cloud oficiales.
- **Prerrequisitos:** `../local-api/spec.md`, `../rest-api/spec.md`, `../access-control/spec.md`.
- **Relacionado:** URLs descriptivas y renombrado en `filename-urls/spec.md`; campo `upload` en `../fields/upload/spec.md`; storage adapters en `storage-adapters/spec.md`; campos generados en `../fields/default-fields/spec.md`.

## Contexto y límites

Uploads es una capacidad de **colección**. Al habilitarla, FlexiCMS convierte la colección en el catálogo de documentos que representan archivos: crea metadatos de archivo, integra el ciclo de vida CRUD con un storage y permite entregar el contenido con el access control de la colección. El field `type: 'upload'` es distinto: selecciona y guarda una referencia a uno de esos documentos; no recibe ni almacena el binario por sí mismo.

El diseño mantiene la sintaxis familiar de Payload (`upload: true | options`, `file`, `filePath`, `mimeTypes`, `imageSizes`) donde es compatible, pero la implementación usa `defineConfig`, la instancia `flexicms`, `getFlexicms()` y el pipeline existente de la Local API. No se introduce dependencia de una Local API de Payload.

## Requisitos

### U1 — Configuración de colección

- **U1.1** Una colección habilita uploads con `upload: true` o `upload: UploadConfig`. Sin `upload`, es una colección CRUD normal y no acepta archivos.
- **U1.2** FlexiCMS expone `Collection.upload?: true | UploadConfig`; la opción objeto configura el comportamiento de esa colección. `true` materializa los defaults.
- **U1.3** `UploadConfig` define `adapter`, `staticDir`, `prefix`, `useCompositePrefixes`, `filesRequiredOnCreate`, `mimeTypes`, `imageSizes`, `adminThumbnail`, `displayPreview`, `bulkUpload`, `hideFileInputOnCreate`, `hideRemoveFile`, `disableAccessControl`, `crop` y `pasteURL` (`boolean | { allowList?: PasteURLAllowItem[] }`). Las opciones Admin se serializan sin exponer funciones server-side. Estado: todas están tipadas y validadas donde corresponde. `crop` y `pasteURL` se reflejan en `FormUploadMeta` (`buildFormMeta`); `disableAccessControl` y `generateURL` están implementados en runtime según U6.3.
- **U1.4** El storage local es el adapter predeterminado del core. La configuración de un adapter externo se inyecta en `upload.adapter`; su contrato está en `storage-adapters/spec.md`.
- **U1.5** `staticDir` configura únicamente el adapter local; su default es el directorio de la colección bajo `uploads/<collection-slug>`, relativo al root del proyecto. Una ruta relativa no depende del directorio de trabajo accidental del proceso. El nombre físico/clave de storage no deriva sin sanitización del filename recibido.
- **U1.6** La config global `FlexiCmsConfig.upload` aplica límites de request compartidos; los `mimeTypes`, image sizes y comportamiento de UI son por colección. FlexiCMS expone sus propias opciones acotadas y no filtra opciones Busboy específicas.
- **U1.7** Defaults: `filesRequiredOnCreate: true`, `bulkUpload: true`, `useCompositePrefixes: false`, `disableAccessControl: false`, sin `prefix`; MIME acepta tipos seguros si no hay `mimeTypes`. `staticDir` usa el default de U1.5.

```ts
import { defineConfig } from './src/lib/flexi'
import { s3StorageAdapter } from '@flexicms/storage-s3'

export default defineConfig({
  // ...
  upload: {
    requestSizeLimit: 50 * 1024 * 1024,
    limits: { fileSize: 20 * 1024 * 1024 },
  },
  collections: [
    {
      slug: 'media',
      upload: {
        adapter: s3StorageAdapter({ bucket: process.env.MEDIA_BUCKET! }),
        mimeTypes: ['image/*', 'application/pdf'],
        filesRequiredOnCreate: true,
      },
      fields: [{ name: 'alt', type: 'text' }],
    },
  ],
})
```

### U2 — Documento y metadatos

- **U2.1** Al habilitar uploads, FlexiCMS incorpora los campos administrados `filename`, `mimeType` y `filesize`. `width` y `height` se rellenan si el procesador reconoce una imagen.
- **U2.2** `url` es una URL calculada para servir el archivo y no es la identidad del objeto en storage. `storageKey`, `storageAdapter` y claves equivalentes son metadatos internos: no son editables por el cliente ni se exponen por defecto en la API/Admin.
- **U2.3** Con `imageSizes`, se genera `sizes`, indexado por el nombre declarado; cada variante conserva sus metadatos propios (filename, MIME, tamaño, dimensiones y URL). Sus `storageKey`/`storageAdapter` se guardan internamente por variante y no se exponen en la respuesta pública. `focalX`/`focalY` solo se materializan cuando la función de focal point está habilitada.
- **U2.4** Los campos de upload administrados se integran con el esquema, casting, validación, proyección y sanitización común. Los usuarios no pueden sobrescribir `storageKey`, `storageAdapter` ni los datos derivados del binario enviándolos en `data`; `filename` solo puede cambiar mediante el flujo de renombrado definido en `filename-urls/spec.md`.
- **U2.5** Los campos opcionales de negocio (`alt`, `caption`, etc.) siguen declarándose como campos regulares de la colección.
- **U2.6** `adminThumbnail` acepta el nombre de una variante o una función server-side que produce una URL. Una función no se serializa al cliente. Sin una variante configurada se usa la URL principal cuando el tipo de archivo permite preview.
- **U2.7** Si se habilitan prefixes, la colección dispone de un `prefix` por documento (campo opcional) que solo representa una ruta lógica. El valor se normaliza, se persiste con el documento y nunca se interpreta como ruta física arbitraria.

La política de generación y override de estos campos se mantiene sincronizada con `../fields/default-fields/spec.md`.

### U3 — Entrada desde Local API y REST

- **U3.1** `flexicms.create({ collection, data, file })` crea el documento y persiste el archivo. El tipo común `UploadFileInput` es `{ name: string; size: number; mimeType: string; data: Uint8Array }`; `Buffer` es válido por ser `Uint8Array`.
- **U3.2** En entornos Node, `flexicms.create({ collection, data, filePath })` admite una ruta de archivo local como conveniencia para scripts/seeds. `file` y `filePath` son mutuamente excluyentes; `filePath` no convierte URLs remotas en fuentes válidas.
- **U3.3** `flexicms.update({ collection, id, data, file? | filePath? })` reemplaza el binario solo si se proporciona un nuevo archivo; sin archivo conserva el existente. El reemplazo no se permite en un `update` multi-documento por `where` en la primera versión.
- **U3.4** Las operaciones de Local API ejecutan el pipeline existente de create/update: `overrideAccess`, `user`, hooks, validación, casting, transacción disponible y errores tipados. Los hooks reciben el archivo normalizado en el contexto de operación antes de almacenarlo y no pueden saltarse la validación de límites/MIME.
- **U3.5** La ruta REST de create/update acepta `multipart/form-data` con un único campo `file` y un campo `_payload` JSON con los datos del documento. El endpoint transforma la petición a los mismos argumentos de Local API; REST no implementa un segundo pipeline de uploads.
- **U3.6** Una subida por REST y la operación equivalente por Local API producen la misma forma de documento y ejecutan los mismos hooks y validaciones, excepto las diferencias propias del contexto HTTP (`req`, cookies y status/envelope de respuesta).
- **U3.7** Crear un documento upload sin archivo falla por defecto (`filesRequiredOnCreate: true`). Si se configura `false`, el documento puede crearse sin binario, pero no obtiene metadatos ficticios ni URL descargable.
- **U3.8** Para colecciones sin `upload`, `file`/`filePath` se rechazan explícitamente. Si se proporcionan ambos, se devuelve un error de validación antes de leer o persistir el archivo.
- **U3.9** Los errores de subida son errores tipados de la Local API; REST los traduce a su contrato HTTP normal. Límites excedidos se traducen a HTTP 413; MIME no permitido y archivos requeridos a errores de validación.
- **U3.10** `filePath` solo existe como argumento top-level de Local API en runtimes Node. REST nunca acepta rutas del filesystem ni interpreta un `filePath` dentro de `data`/`_payload` como input de archivo.
- **U3.11** `flexicms.removeUploadFile({ collection, id })` quita el archivo y sus metadatos gestionados, pero conserva el documento. Requiere access `update` y ejecuta los hooks de update. REST expone la misma operación mediante `DELETE /api/{collection}/{id}/file`; no debe confundirse con `DELETE /api/{collection}/{id}`, que elimina el documento.

```ts
const flexicms = await getFlexicms()

await flexicms.create({
  collection: 'media',
  data: { alt: 'Cabecera' },
  filePath: './seed/hero.jpg',
})
```

### U4 — Ciclo de vida y consistencia

- **U4.1** Create escribe el objeto y variantes antes de persistir el documento. Si la escritura en base de datos falla, FlexiCMS intenta borrar los objetos recién escritos y conserva el error original.
- **U4.2** Replace escribe las nuevas variantes antes de cambiar el documento; el documento solo referencia las nuevas claves tras persistir correctamente. Después se elimina el objeto anterior. Los fallos de limpieza se registran con contexto suficiente para reintentar; no se revierte una actualización que ya apunta al archivo nuevo.
- **U4.3** Delete elimina el documento según el pipeline de acceso/hooks e intenta eliminar todos sus objetos/variantes. Storage y DB no comparten una transacción distribuida: un fallo de borrado de objeto debe quedar registrado y ser reintentable, no ocultarse.
- **U4.4** Los nombres/keys de objetos son únicos por upload y no dependen solo del filename original. Los directorios/prefixes se normalizan para evitar traversal y separadores inesperados.
- **U4.5** Todas las operaciones de storage (`put`, `get`, `delete`) son idempotentes cuando la semántica del proveedor lo permite; borrar un objeto ya ausente no debe impedir borrar el documento.
- **U4.6** Al quitar solo el archivo, primero se persisten como vacíos los metadatos gestionados y luego se borran el original y sus variantes. Si DB falla, se conserva archivo/documento; si storage falla tras el commit, el documento queda sin archivo y el objeto huérfano se registra para reintento. La operación es idempotente cuando el documento ya no tiene archivo.

### U5 — Validación, límites y seguridad

- **U5.1** `mimeTypes` acepta MIME exactos y wildcards (`image/*`). Se valida server-side; filtrar el selector del navegador no es validación. La MIME declarada por el cliente no se considera prueba suficiente del contenido.
- **U5.2** Se rechazan por defecto tipos de archivo peligrosos/ejecutables. No existe una opción que omita a la vez MIME allowlist y controles de seguridad.
- **U5.3** Los límites se aplican antes de persistir y también en la ruta REST: request total `50 MiB`, un archivo por operación con máximo individual `20 MiB`, máximo 20 campos y `1 MiB` por campo como defaults iniciales. Se pueden reducir/aumentar explícitamente con límites finitos y válidos; `Infinity` no desactiva los límites en producción.
- **U5.4** La implementación debe limitar el consumo de memoria. El contrato del adapter permite que la implementación use streams; no se debe copiar un archivo de tamaño ilimitado a memoria con `request.formData()` antes de comprobar límites. **Estado actual:** el parser REST limita primero el tamaño del body y después lo materializa mediante `Request.formData()`/`Uint8Array`; está acotado por los límites configurados, pero no es streaming.
- **U5.5** El filename se normaliza para su almacenamiento y `Content-Disposition`; nunca se concatena directamente como una ruta física. Se evita `../`, null bytes y nombres ambiguos.
- **U5.6** Paste URL está implementado en el Admin: si `upload.pasteURL` no es `false`, el navegador intenta primero la descarga client-side (como Payload) y, si falla por CORS/red, usa el endpoint autenticado `GET /api/admin/upload/paste-url?collection={slug}&src={url}` (con `id` opcional) que exige sesión Admin y access `create` (o `update` sobre el documento). El servidor valida `http`/`https`, bloquea credenciales embebidas, direcciones privadas/loopback/link-local/multicast y `localhost`, aplica la `allowList` de `upload.pasteURL` cuando está configurada, revalida cada redirección (máximo 3), aplica timeout y los límites de tamaño/MIME de la colección y normaliza el archivo con `normalizeUploadFile` antes de devolverlo al navegador. `upload.pasteURL: false` oculta y desactiva el flujo. El archivo final sigue entrando por el multipart normal de create/update (mismas validaciones, hooks y storage).
- **U5.7** La plataforma puede imponer un límite menor que `FlexiCmsConfig.upload`; la configuración no puede sobrepasar el límite del runtime/hosting. Por ejemplo, Vercel Functions limita el body del upload server-side a 4.5 MB; client uploads quedan fuera de la primera versión.

### U6 — Entrega de archivos y acceso

- **U6.1** La URL canónica devuelta por la API es `/api/{collection}/{id}/file/{filename}`. El endpoint compatible `/api/{collection}/{id}/file` sigue sirviendo el archivo. La resolución, los redirects `308` por filename obsoleto o incorrecto y el access control siguen `filename-urls/spec.md`; el archivo se sirve a través de FlexiCMS, no de un directorio público del filesystem.
- **U6.2** Las respuestas de archivos incluyen `Content-Type`, `Content-Length` cuando esté disponible, `Content-Disposition` seguro y cabeceras de cache razonables. `modifyResponseHeaders` podrá extenderlas en una fase posterior, sin eliminar por defecto cabeceras de seguridad.
- **U6.3** Un adapter produce URLs públicas/directas solo si el usuario configura explícitamente `disableAccessControl: true` para esa colección. Esa opción nunca se activa automáticamente por instalar un adapter cloud. Con el opt-in, `uploadURL` delega en `adapter.generateURL` (`string | Promise<string>`, con cache por clave dentro de una misma lectura) tanto para el original como para cada variante, y `doc.url` expone esa URL en la Local API y en REST. El proxy `/api/{collection}/{id}/file/{filename}` sigue existiendo: valida el access `read` del documento y responde `302` hacia la URL externa, o `308` si el filename de la petición no es el canónico, con `Cache-Control: no-store`. Sin opt-in, o si el adapter no implementa `generateURL` (p. ej. storage local), la URL pública sigue siendo la ruta proxy y el binario se sirve con los headers de seguridad de FlexiCMS. Una URL directa/CDN queda fuera de esos headers: es responsabilidad de quien opta.
- **U6.4** El field `upload` y las operaciones de populate no conceden acceso al binario por sí mismos. Las políticas de lectura del documento objetivo y la ruta de archivo se verifican por separado.
- **U6.5** La Local API retorna el documento y su URL; el serving binario es una operación HTTP. No se añade un método binario a `flexicms` como parte de esta spec.
- **U6.6** Una variante se sirve por el mismo endpoint del documento mediante `?size={name}`. El ID identifica el Media y el nombre de tamaño selecciona la variante guardada; su `storageKey` nunca se deduce del filename. La ruta protege cada variante con el mismo access `read`.

### U7 — Imágenes y Admin

- **U7.1** `imageSizes` crea variantes solo para imágenes válidas; cada tamaño admite un `fit` de Sharp (`cover`, `contain`, `fill`, `inside` u `outside`). Si no se configura, se conserva el comportamiento `inside` sin ampliar imágenes menores. `cover` puede recortar para llenar el rectángulo. El original se conserva sin transformación salvo que se aplique un crop explícito (`uploadEdits.crop`): el crop se aplica con Sharp antes de generar las variantes, actualiza dimensiones/tamaño/MIME del original y regenera todas las variantes desde la imagen recortada. Cada objeto original/variante usa su propia storage key y el mismo adapter configurado.
- **U7.2** Sharp es una dependencia opcional. Si no está disponible se pueden subir imágenes sin tamaños y las dimensiones quedan desconocidas; solicitar variantes sin procesador genera un error claro y no simula resultados.
- **U7.3** El Admin muestra el widget de subida estilo Payload en el formulario de la colección upload, alineado con los campos: estado vacío con dropzone (`Select a file` / `Paste URL` y `or drag and drop a file`, con drag-and-drop y paste de archivos), estado Paste URL (input, `Add file`, cancelar), estado de archivo seleccionado (thumbnail, input de filename que renombra el `File`, `Edit Image`, quitar selección) y estado publicado (thumbnail, filename enlazado al original, botón de copiar URL con feedback, metadatos `tamaño - ancho x alto - mimeType`, `Edit Image` y quitar archivo). Respeta `mimeTypes`, `required`, access, `displayPreview`, `hideFileInputOnCreate`, `hideRemoveFile` y `bulkUpload`. El drawer de edición de imagen se abre a la derecha, muestra el título `Editing {filename}`, acciones `Cancel`/`Apply Changes`, área de imagen con selección redimensionable/movible/dibujable, handles, overlay, inputs `Width (px)`/`Height (px)`, `Reset` y descripción; `Apply Changes` deja un crop pendiente que se envía al guardar como `uploadEdits` y se aplica en servidor al archivo nuevo o al existente (sin archivo nuevo). `adminThumbnail` puede seleccionar una variante por nombre o calcular una URL con una función server-side; esta función no se serializa al cliente. `bulkUpload` crea un documento por archivo, usando el mismo endpoint/pipeline que una subida individual. Evidencia: `UploadFieldWidget.svelte`, `UploadCropDrawer.svelte`, `DocForm.svelte`, `test/core/integration/uploads-edits-test.int.spec.ts` y `test/astro/ssr/docform.ssr.spec.spec.ts`.
- **U7.4** `displayPreview`, `hideFileInputOnCreate` y `hideRemoveFile` solo modifican la presentación. Al editar un documento que ya tiene archivo, `hideRemoveFile` oculta el control para quitarlo y el selector para reemplazarlo; si el documento no tiene archivo, el selector permanece disponible. No oculta la acción de eliminar el documento ni cambia permisos/persistencia server-side.
- **U7.5** El crop de imágenes está implementado (U7.1/U7.3). El selector de focal point, direct client uploads, presigned downloads, tags de cache y componentes custom son extensiones posteriores; no bloquean el contrato base.
- **U7.6** En la primera versión quedan diferidos `resizeOptions`, `formatOptions`, `trimOptions`, `constructorOptions`, `withMetadata`, `filenameCompoundIndex`, `allowRestrictedFileTypes`, `skipSafeFetch`, `handlers`, `modifyResponseHeaders`, `externalFileHeaderFilter`, `cacheTags`, `parseNested`, `safeFileNames`, `preserveExtension`, `createParentPath`, `tempFileDir`, `useTempFiles`, `uploadTimeout`, `limitHandler`, `responseOnLimit`, `debug` y `uriDecodeFileNames`. Las opciones que afectan URLs externas/seguridad requieren contrato específico antes de implementarse.

## Criterios de aceptación y estado de implementación

La spec completa aún no está terminada. Las marcas reflejan lo implementado y comprobado actualmente, no solo que el comportamiento esté especificado.

- [x] Configuración básica `upload: true | UploadConfig`, campos administrados, protección de claves internas y storage local.
- [x] U2.7 y U4.4 (prefixes y normalización) implementados y verificados: `normalizeUploadPrefix`/`resolveUploadPrefix`/`createUploadKey` en `src/lib/uploads/storage.ts`, columna `prefix` en `injectUploadFields` (`src/lib/uploads/runtime.ts`) y composición en `storeUpload`. Ver `pnpm test:uploads:prefixes`.
- [x] Local API `file`/`filePath` para create/update, validaciones principales y ciclo de vida básico de create/replace/delete.
- [x] Parser REST multipart para `file` + `_payload`, con límites del body antes de parsearlo y delegación al pipeline de Local API.
- [x] Serving proxy protegido, rutas legacy y descriptiva, y canonicalización por `308` al filename actual; ver cobertura y alcance en `filename-urls/spec.md`.
- [x] Admin de archivo con widget estilo Payload (dropzone, Paste URL, archivo seleccionado con rename, tarjeta publicada con copiar URL/metadatos/Edit Image/quitar), preview, rename y bulk upload; evidencia en `packages/astro/src/components/admin/UploadFieldWidget.svelte`, `DocForm.svelte` y `test/astro/ssr/docform.ssr.spec.spec.ts`.
- [x] Image Sizes con Sharp opcional, dimensiones, variantes persistidas/servidas, URLs públicas sin keys internas y resolución Admin de `adminThumbnail`.
- [x] Crop de imágenes funcional: drawer a la derecha con selección interactiva y inputs Width/Height, `uploadEdits.crop` en Local API (`CreateOptions`/`UpdateOptions`) y REST (`?uploadEdits=` JSON), recorte Sharp antes de variantes tanto para archivo nuevo como para el binario existente (reemplazo con limpieza del objeto previo) y validaciones de crop/crop deshabilitado/MIME. Evidencia: `test/core/integration/uploads-edits-test.int.spec.ts` (`pnpm test:uploads:edits`), `packages/core/src/uploads/image-processing.ts`, `packages/core/src/uploads/edits.ts`, `packages/core/src/local-api/operations.ts`.
- [x] Paste URL con fallback server-side autenticado, allowlist opcional, bloqueo SSRF de hosts privados/loopback/redirects, timeout y límites de tamaño/MIME; asistente en `UploadFieldWidget.svelte` y endpoint `GET /api/admin/upload/paste-url` (`packages/core/src/uploads/paste-url.ts`, `test/core/integration/uploads-edits-test.int.spec.ts`).
- [x] Cobertura inicial de integración HTTP REST contra Astro para create/reemplazo multipart, errores, límites (incluido body real sobredimensionado a través del dispatcher), serving, rename y write access.
- [x] Verificar por HTTP a través del dispatcher Astro la denegación `read` al binario en rutas legacy/canónica, incluido filename obsoleto sin revelar `Location`.
- [ ] Completar cobertura de fallos de adapters/DB/storage y paridad amplia de hooks/Local API. La matriz core local cubre fallo de create DB con cleanup, fallos de `put`/`db.update` durante replace, fallo de delete DB sin tocar storage, cleanup fallido tras replace exitoso con log y retry, fallo de delete de objeto con log/retry, keys únicas para filenames repetidos e idempotencia con objetos ausentes. Los hooks `beforeOperation`, `beforeValidate`, `beforeChange` y `afterChange` se comparan en create/replace/update regular por REST y Local API, incluyendo el rechazo de `beforeChange` sin alterar documento ni storage. Los prefixes y la conformidad de adapters externos tienen suite propia; quedan escenarios adicionales de hooks y faults propios de cada proveedor cloud.
- [x] `hideRemoveFile` oculta quitar y reemplazar el binario cuando el documento ya tiene un archivo; permite seleccionar uno cuando no lo tiene. Las acciones para eliminar el documento se mantienen independientes en DocForm y las vistas de colección.
- [x] `removeUploadFile` y `DELETE /api/{collection}/{id}/file` quitan el binario/metadatos sin borrar el documento y respetan update access.
- [x] Implementación del field referencial con dropzone estilo Payload, picker en drawer reutilizando `CollectionView` con selección conectada (single sin checkboxes/acciones; múltiple con checkboxes, clic selecciona, doble clic deselecciona y sin borrado), Create New/Edit en `FormDrawer` reutilizando `DocForm`, bulk upload `hasMany` estilo Payload con gestor de archivos/errores/guardado conjunto, drag-and-drop con archivos preseleccionados, `filterOptions`, populate y preview protegido; ver `../fields/upload/spec.md`.
- [x] Create New delega en el formulario normal de la colección destino o en el bulk manager `hasMany` (`BulkUploadForm`), que soporta todos los campos (incluidos `array`, `blocks`, `group`, `relationship` y `upload`) y envía `file` + `_payload` al create normal. Seguir `../fields/upload/tasks.md`.
- [x] Añadir prueba HTTP del endpoint de opciones y prueba Local API de archivo → referencia → quitar referencia sin borrar el upload.
- [x] Cubrir el picker/drawers sin navegador: tests HTTP del endpoint de opciones, `createFields`, paginación, `access.create`, hooks, `filterOptions`, previews, `related-form` upload create/edit y serving con `?size=`, más checks de compilación con `svelte/compiler` de `UploadReferenceField.svelte`, `UploadPickerDrawer.svelte` y `BulkUploadForm.svelte`; validación visual manual en navegador. Seguir `../fields/upload/tasks.md`.
- [x] Prefixes: `normalizeUploadPrefix` (NFKC, saneado, rechazo de rutas absolutas/backslash/NUL/traversal), composición con `resolveUploadPrefix` (parity con `docs/upload/storage-adapters.md`: el prefijo de documento ya contenido en el de colección se usa tal cual y cualquier otro se anida; `useCompositePrefixes: true` siempre combina), columna `prefix` inyectada solo cuando hay prefixes configurados, y backward compatibility: los paths persistidos se leen, sirven, reemplazan y borran por su `storageKey` aunque cambie `upload.prefix`; el reemplazo escribe bajo el prefijo vigente y limpia la ubicación previa. Verificación en `test/core/integration/uploads-prefixes-test.int.spec.ts` (`pnpm test:uploads:prefixes`, 39/39).
- [x] Suite de conformidad reutilizable para `UploadStorageAdapter` (`scripts/lib/upload-conformance.ts`): store/read/serving/replace/`removeUploadFile`/delete en cascada, idempotencia ante objetos ausentes, bytes y `contentType`, no filtrado de `storageKey`, respeto del prefijo, guarda de.adapter ajeno (migración) y contrato de `generateURL`. Se ejecuta contra storage local y un adapter externo en memoria (`pnpm test:uploads:conformance`, 52/52, incluido el consumo de `generateURL` solo con opt-in).
- [x] Runtime de `disableAccessControl`/`generateURL` (U6.3): URL externa solo con opt-in explícito y adapter que declara `generateURL` (sync o async), aplicada al original y a las variantes con cache por clave; el proxy pasa a `302`/`308` hacia esa URL tras validar el access `read`; sin opt-in se conserva la ruta proxy. Verificación en `test/core/integration/uploads-public-url-test.int.spec.ts` (`pnpm test:uploads:public-url`).
- [ ] Packages cloud oficiales y pruebas de conformidad propias de cada proveedor; el contrato ya tiene suite reutilizable y `@flexicms/storage-s3` está implementado; siguen faltando `-gcs`, `-azure`, `-r2`, `-uploadthing`. Seguir `storage-adapters/spec.md`.

`pnpm test:uploads`, `pnpm test:uploads:http`, `pnpm typecheck` y `pnpm build` pasan tras los cambios registrados en `tasks.md`; `pnpm exec tsx scripts/ssr-check-docform.ts` y `pnpm exec tsx test/astro/ssr/ssr-check-collection-view.spec.ts` verifican `hideRemoveFile` y que la eliminación de documentos permanezca independiente. Los tests también verifican `removeUploadFile` por Local API/HTTP, update access y que el documento persiste sin archivo. El test HTTP compara create/replace y update regular con hooks por REST y Local API, verifica que `filePath` se rechaza dentro de `_payload` y comprueba que un error de `beforeChange` no cambia el documento ni deja archivos nuevos. El test core comprueba que documentos de upload creados sin archivo siguen permitiendo lecturas y updates regulares, y que `hideRemoveFile` no bloquea DELETE por Local API. Tanto el body sobredimensionado como `read` denegado se verifican a través del dispatcher HTTP real, usando una colección privada fixture para este último. El parser REST aún materializa el body limitado en memoria; no debe describirse como streaming.

## Fuera de alcance inicial

- Local API de Payload y nombres globales `payload`.
- GraphQL y `filePath` desde el navegador.
- Uploads directos del cliente, presigned URLs, custom upload UI, focal point, multi-file en una operación CRUD. (Paste URL y crop ya están implementados según U5.6/U7.1/U7.3.)
- Transacción distribuida entre la base de datos y proveedores externos. Los fallos parciales se tratan según U4.
