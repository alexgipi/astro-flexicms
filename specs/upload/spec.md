# Spec Uploads — FlexiCMS

- **Referencia:** `docs/upload/overview.md` (Payload), adaptada a la arquitectura Astro de FlexiCMS.
- **Ámbito:** habilitar uploads en colecciones, procesar y persistir archivos, metadatos, acceso y serving; integración común con Local API y REST.
- **Última actualización:** 2026-09-25
- **Estado:** implementación parcial verificada. Están implementados el storage local, el pipeline de Local API, parser multipart REST, serving protegido, URLs descriptivas/renombrado y Image Sizes con Sharp opcional y `adminThumbnail`. Los tests HTTP verifican un body realmente sobredimensionado y la denegación `read` en las rutas legacy/canónica a través del dispatcher Astro, incluyendo filename obsoleto sin `Location`. Los tests core verifican cleanup/conservación del estado previo ante fallos de replace y borrado. Las pruebas HTTP comparan la ejecución de hooks de create/replace entre REST y Local API, y verifican que el fallo de `beforeChange` no modifica el documento ni persiste objetos nuevos. Siguen pendientes cobertura más amplia de fallos, opciones Admin incompletas, el field referencial y adapters externos.
- **Prerrequisitos:** `../local-api/spec.md`, `../rest-api/spec.md`, `../access-control/spec.md`.
- **Relacionado:** URLs descriptivas y renombrado en `filename-urls/spec.md`; campo `upload` en `../fields/upload/spec.md`; storage adapters en `storage-adapters/spec.md`; campos generados en `../fields/default-fields/spec.md`.

## Contexto y límites

Uploads es una capacidad de **colección**. Al habilitarla, FlexiCMS convierte la colección en el catálogo de documentos que representan archivos: crea metadatos de archivo, integra el ciclo de vida CRUD con un storage y permite entregar el contenido con el access control de la colección. El field `type: 'upload'` es distinto: selecciona y guarda una referencia a uno de esos documentos; no recibe ni almacena el binario por sí mismo.

El diseño mantiene la sintaxis familiar de Payload (`upload: true | options`, `file`, `filePath`, `mimeTypes`, `imageSizes`) donde es compatible, pero la implementación usa `defineConfig`, la instancia `flexicms`, `getFlexicms()` y el pipeline existente de la Local API. No se introduce dependencia de una Local API de Payload.

## Requisitos

### U1 — Configuración de colección

- **U1.1** Una colección habilita uploads con `upload: true` o `upload: UploadConfig`. Sin `upload`, es una colección CRUD normal y no acepta archivos.
- **U1.2** FlexiCMS expone `Collection.upload?: true | UploadConfig`; la opción objeto configura el comportamiento de esa colección. `true` materializa los defaults.
- **U1.3** `UploadConfig` soporta, por fases: `adapter`, `staticDir`, `prefix`, `useCompositePrefixes`, `filesRequiredOnCreate`, `mimeTypes`, `imageSizes`, `adminThumbnail`, `displayPreview`, `bulkUpload`, `hideFileInputOnCreate`, `hideRemoveFile` y `disableAccessControl`. Las opciones admin son metadatos serializables cuando pasan al Admin; no se envían funciones de servidor al cliente.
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

### U5 — Validación, límites y seguridad

- **U5.1** `mimeTypes` acepta MIME exactos y wildcards (`image/*`). Se valida server-side; filtrar el selector del navegador no es validación. La MIME declarada por el cliente no se considera prueba suficiente del contenido.
- **U5.2** Se rechazan por defecto tipos de archivo peligrosos/ejecutables. No existe una opción que omita a la vez MIME allowlist y controles de seguridad.
- **U5.3** Los límites se aplican antes de persistir y también en la ruta REST: request total `50 MiB`, un archivo por operación con máximo individual `20 MiB`, máximo 20 campos y `1 MiB` por campo como defaults iniciales. Se pueden reducir/aumentar explícitamente con límites finitos y válidos; `Infinity` no desactiva los límites en producción.
- **U5.4** La implementación debe limitar el consumo de memoria. El contrato del adapter permite que la implementación use streams; no se debe copiar un archivo de tamaño ilimitado a memoria con `request.formData()` antes de comprobar límites. **Estado actual:** el parser REST limita primero el tamaño del body y después lo materializa mediante `Request.formData()`/`Uint8Array`; está acotado por los límites configurados, pero no es streaming.
- **U5.5** El filename se normaliza para su almacenamiento y `Content-Disposition`; nunca se concatena directamente como una ruta física. Se evita `../`, null bytes y nombres ambiguos.
- **U5.6** No se implementa `pasteURL` en la primera versión. La descarga server-side de URLs exige allowlist y mitigaciones SSRF explícitas en una spec futura.
- **U5.7** La plataforma puede imponer un límite menor que `FlexiCmsConfig.upload`; la configuración no puede sobrepasar el límite del runtime/hosting. Por ejemplo, Vercel Functions limita el body del upload server-side a 4.5 MB; client uploads quedan fuera de la primera versión.

### U6 — Entrega de archivos y acceso

- **U6.1** La URL canónica devuelta por la API es `/api/{collection}/{id}/file/{filename}`. El endpoint compatible `/api/{collection}/{id}/file` sigue sirviendo el archivo. La resolución, los redirects `308` por filename obsoleto o incorrecto y el access control siguen `filename-urls/spec.md`; el archivo se sirve a través de FlexiCMS, no de un directorio público del filesystem.
- **U6.2** Las respuestas de archivos incluyen `Content-Type`, `Content-Length` cuando esté disponible, `Content-Disposition` seguro y cabeceras de cache razonables. `modifyResponseHeaders` podrá extenderlas en una fase posterior, sin eliminar por defecto cabeceras de seguridad.
- **U6.3** Un adapter puede producir URLs públicas/directas solo si el usuario configura explícitamente `disableAccessControl: true` para esa colección. Esa opción es una decisión explícita que permite omitir la ruta protegida; nunca se activa automáticamente por instalar un adapter cloud.
- **U6.4** El field `upload` y las operaciones de populate no conceden acceso al binario por sí mismos. Las políticas de lectura del documento objetivo y la ruta de archivo se verifican por separado.
- **U6.5** La Local API retorna el documento y su URL; el serving binario es una operación HTTP. No se añade un método binario a `flexicms` como parte de esta spec.
- **U6.6** Una variante se sirve por el mismo endpoint del documento mediante `?size={name}`. El ID identifica el Media y el nombre de tamaño selecciona la variante guardada; su `storageKey` nunca se deduce del filename. La ruta protege cada variante con el mismo access `read`.

### U7 — Imágenes y Admin

- **U7.1** `imageSizes` crea variantes solo para imágenes válidas; cada tamaño admite un `fit` de Sharp (`cover`, `contain`, `fill`, `inside` u `outside`). Si no se configura, se conserva el comportamiento `inside` sin ampliar imágenes menores. `cover` puede recortar para llenar el rectángulo. El original se conserva sin transformación. Cada objeto original/variante usa su propia storage key y el mismo adapter configurado.
- **U7.2** Sharp es una dependencia opcional. Si no está disponible se pueden subir imágenes sin tamaños y las dimensiones quedan desconocidas; solicitar variantes sin procesador genera un error claro y no simula resultados.
- **U7.3** El Admin muestra metadatos/preview, selector de archivo y reemplazo/eliminación respetando `mimeTypes`, required y access. `adminThumbnail` puede seleccionar una variante por nombre o calcular una URL con una función server-side; esta función no se serializa al cliente. `bulkUpload` crea un documento por archivo, usando el mismo endpoint/pipeline que una subida individual.
- **U7.4** `displayPreview`, `hideFileInputOnCreate` y `hideRemoveFile` solo modifican la presentación; no cambian las reglas server-side de seguridad ni persistencia.
- **U7.5** Crop/focal-point UI, direct client uploads, presigned downloads, tags de cache y componentes custom son extensiones posteriores; no bloquean el contrato base.
- **U7.6** En la primera versión quedan diferidos `resizeOptions`, `formatOptions`, `trimOptions`, `constructorOptions`, `withMetadata`, `filenameCompoundIndex`, `allowRestrictedFileTypes`, `skipSafeFetch`, `handlers`, `modifyResponseHeaders`, `externalFileHeaderFilter`, `cacheTags`, `parseNested`, `safeFileNames`, `preserveExtension`, `createParentPath`, `tempFileDir`, `useTempFiles`, `uploadTimeout`, `limitHandler`, `responseOnLimit`, `debug` y `uriDecodeFileNames`. Las opciones que afectan URLs externas/seguridad requieren contrato específico antes de implementarse.

## Criterios de aceptación y estado de implementación

La spec completa aún no está terminada. Las marcas reflejan lo implementado y comprobado actualmente, no solo que el comportamiento esté especificado.

- [x] Configuración básica `upload: true | UploadConfig`, campos administrados, protección de claves internas y storage local.
- [x] Local API `file`/`filePath` para create/update, validaciones principales y ciclo de vida básico de create/replace/delete.
- [x] Parser REST multipart para `file` + `_payload`, con límites del body antes de parsearlo y delegación al pipeline de Local API.
- [x] Serving proxy protegido, rutas legacy y descriptiva, y canonicalización por `308` al filename actual; ver cobertura y alcance en `filename-urls/spec.md`.
- [x] Admin básico para seleccionar/reemplazar archivos, preview, rename y bulk upload.
- [x] Image Sizes con Sharp opcional, dimensiones, variantes persistidas/servidas, URLs públicas sin keys internas y resolución Admin de `adminThumbnail`.
- [x] Cobertura inicial de integración HTTP REST contra Astro para create/reemplazo multipart, errores, límites (incluido body real sobredimensionado a través del dispatcher), serving, rename y write access.
- [x] Verificar por HTTP a través del dispatcher Astro la denegación `read` al binario en rutas legacy/canónica, incluido filename obsoleto sin revelar `Location`.
- [ ] Completar cobertura de fallos de adapters/DB/storage y paridad amplia de hooks/Local API. Hay tests para hooks `beforeOperation`, `beforeValidate`, `beforeChange` y `afterChange` en create/replace por REST y Local API, incluyendo el rechazo de `beforeChange` sin alterar documento ni storage. Los tests core cubren fallo de create en DB, fallos de `put` de variante y `db.update` durante replace, y fallo de delete de variante con clave registrada y reintento; siguen pendientes más escenarios.
- [ ] Aplicar y verificar todas las opciones Admin, incluido `hideRemoveFile`.
- [ ] Upload field referencial con picker/populate; seguir `../fields/upload/spec.md`.
- [ ] Adapters cloud oficiales y pruebas de conformidad; seguir `storage-adapters/spec.md`.

`pnpm test:uploads`, `pnpm test:uploads:http`, `pnpm typecheck` y `pnpm build` se han ejecutado y pasan según el estado registrado en `tasks.md`. El test HTTP compara create/replace con hooks por REST y Local API y comprueba que un error de `beforeChange` no cambia el documento ni deja archivos nuevos. Tanto el body sobredimensionado como `read` denegado se verifican a través del dispatcher HTTP real, usando una colección privada fixture para este último. El parser REST aún materializa el body limitado en memoria; no debe describirse como streaming.

## Fuera de alcance inicial

- Local API de Payload y nombres globales `payload`.
- GraphQL y `filePath` desde el navegador.
- Fetch remoto por URL, uploads directos del cliente, presigned URLs, custom upload UI, crop/focal point, multi-file en una operación CRUD.
- Transacción distribuida entre la base de datos y proveedores externos. Los fallos parciales se tratan según U4.
