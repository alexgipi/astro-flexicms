# Spec Storage Adapters — FlexiCMS

- **Referencia:** [`../../../docs/upload/storage-adapters.md`](../../../docs/upload/storage-adapters.md) (Payload), adaptada al runtime y contrato de FlexiCMS.
- **Ámbito:** contrato de `UploadStorageAdapter`, configuración por colección y plugin `s3Storage`, y paquetes oficiales workspace `@flexicms/storage-*`.
- **Última actualización:** 2026-12-27
- **Estado:** implementación parcial. El contrato core, el storage local y `@flexicms/storage-s3` (AWS S3/S3-compatible, adapter directo y plugin `s3Storage` compatible con Payload) están implementados y probados. `get` devuelve un `ReadableStream`, pero `put` todavía recibe `UploadFileInput` con `Uint8Array`; los otros paquetes cloud siguen pendientes. `generateURL` se consume en runtime solo con `disableAccessControl: true` explícito; `signedDownloads` usa URLs firmadas opt-in tras el access check.
- **Prerrequisitos:** [`../spec.md`](../spec.md) (Uploads), [`../../local-api/spec.md`](../../local-api/spec.md).
- **Decisión:** adapters externos son paquetes opt-in. El storage local predeterminado forma parte del core y no requiere paquete.
- **Distribución:** `@flexicms/storage-s3` (y los futuros adapters) se publican en lockstep con el resto según [`../../distribution/npm-packages/spec.md`](../../distribution/npm-packages/spec.md).

## Requisitos

### A1 — Contrato compartido del adapter

- **A1.1** El contrato autoritativo `UploadStorageAdapter` vive en `src/lib/flexi/types.ts` y se exporta junto a `defineConfig`. Los paquetes cumplen el contrato estructuralmente y no importan el runtime de la app.
- **A1.2** Cada instancia declara `name` y operaciones `put`, `get` y `delete`. El core construye una key estable y entrega la key al adapter; el adapter no muta el documento ni su access policy.
- **A1.3** `put` recibe collection, key, nombre original seguro, MIME verificado, tamaño y fuente binaria (`Uint8Array` o `ReadableStream<Uint8Array>`). Devuelve opcionalmente metadata del proveedor, nunca secretos.
- **A1.4** `get` devuelve un stream Web y headers opcionales (`contentType`, `contentLength`, `etag`, `lastModified`) para servir archivos sin exigir materialización completa en memoria.
- **A1.5** `delete` recibe collection y key y es idempotente. Errores de proveedor se propagan al ciclo de vida del core, que gestiona orden y logging como `../spec.md` U4.
- **A1.6** `generateURL?` puede proporcionar una URL de destino. Por defecto FlexiCMS utiliza su ruta proxy protegida; la URL externa solo reemplaza esa ruta con `disableAccessControl: true` explícito.
- **A1.7** Ningún adapter recibe `req.user`, cookies ni headers de sesión salvo una opción documentada y filtrada; no se envían cookies FlexiCMS a proveedores.
- **A1.8** `generateSignedURL?` puede proporcionar una URL temporal firmada para descargas directas. El core solo la invoca después de comprobar el access `read` del documento; devolver `null`/`undefined` mantiene el streaming por el proxy. Client uploads, multipart/chunked upload del proveedor y recibos de upload directo siguen siendo capacidades opcionales futuras.

Forma conceptual (nombres ilustrativos; el código final debe corresponder a estos datos):

```ts
interface UploadStorageAdapter {
  name: string
  put(args: PutUploadArgs): Promise<void>
  get(args: GetUploadArgs): Promise<StoredUpload | null>
  delete(args: DeleteUploadArgs): Promise<void>
  generateURL?(args: GenerateUploadURLArgs): string | Promise<string>
  generateSignedURL?(args: GenerateSignedUploadURLArgs): string | null | undefined | Promise<string | null | undefined>
}
```

### A2 — Selección/configuración y coexistencia

- **A2.1** El adapter se configura por colección mediante `collection.upload.adapter`; si no se especifica, se usa el adapter local. El plugin `s3Storage` (A6) aplica ese mismo contrato a varias colecciones.
- **A2.2** Configurar un adapter solo afecta las colecciones que lo referencian. No se altera implícitamente access, URL o límites globales. En FlexiCMS no existe `disableLocalStorage`: asignar `upload.adapter` hace que la colección use el adapter en lugar del storage local.
- **A2.3** `enabled` opcional en las fábricas puede desactivar condicionalmente el adapter, pero la forma efectiva de desarrollo local es omitir `adapter` y usar el almacenamiento local. Un adapter desactivado no puede dejar una colección sin backend silenciosamente.
- **A2.4** `upload.prefix` es el prefix de colección y el campo opcional `prefix` del documento es el prefix de documento. El core los normaliza y compone antes de `put`; el adapter no vuelve a concatenarlos. Sin `useCompositePrefixes`, un document prefix igual al collection prefix o situado debajo de él en un límite de segmento (`collection/…`) se usa tal cual; los demás se anidan debajo del collection prefix. Con `useCompositePrefixes: true`, siempre se concatenan, aunque eso repita el collection prefix.
- **A2.4.1** Ejemplo con collection prefix `uploads`: document prefix `uploads/user-123` genera `uploads/user-123` por defecto y `uploads/uploads/user-123` con `useCompositePrefixes: true`; document prefix `user-123` genera `uploads/user-123` en ambos modos.
- **A2.4.2** El key resuelto que ya se persistió es la fuente de verdad para reads, URL, replace cleanup y delete. Cambiar prefixes no mueve objetos existentes; una migración de proveedor/rutas es una tarea separada. Al reemplazar, se escribe con la configuración actual y se limpia el key previo guardado.
- **A2.5** `bucket`, container, credentials, region, endpoint y opciones de SDK son específicos del proveedor y se validan en la factory del paquete; no forman parte de `UploadStorageAdapter`. `prefix` y `useCompositePrefixes` son opciones comunes de core.
- **A2.6** Un mismo proceso puede usar distintos adapters en colecciones diferentes. Cada documento guarda internamente el nombre del adapter y sus keys. Cambiar el adapter configurado para una colección no migra objetos; hasta completar una migración explícita, el core no debe enviar keys antiguas a un backend nuevo ni fingir que se migraron.

### A3 — Seguridad y serving

- **A3.1** Las operaciones `put/get/delete` reciben keys normalizadas, no rutas arbitrarias del cliente.
- **A3.2** `get` para la URL proxy siempre se invoca después de comprobar `read` en el documento upload. `generateSignedURL` también se invoca solo después de ese access check.
- **A3.3** `generateURL`/acceso público se usa solo cuando la config lo autoriza y la colección permite omitir Access Control. Para recursos privados no se devuelve una URL pública persistente.
- **A3.4** Las URLs firmadas (`generateSignedURL`/`signedDownloads`) tienen TTL limitado y solo se emiten tras el access check. El `url` del documento sigue siendo la ruta proxy protegida (salvo opt-in de `disableAccessControl: true`); el endpoint responde `302` a la URL firmada sin cachearla como URL pública persistente.
- **A3.5** CORS/client direct uploads y headers externos se configuran por proveedor/origen; no se habilita `*` ni se exponen credenciales desde el server.

### A4 — Paquetes del monorepo

Cada package está bajo `packages/<adapter>/` y su `package.json` declara `name`, `version`, `private: true`, `type: 'module'`, `main`/`types`, `exports` (`types`/`import`/`default`) hacia `src/index.ts`, dependencies del SDK del proveedor y script `typecheck`. Cada uno tiene `tsconfig.json`; no requiere build/dist ni publicación npm en esta etapa. `pnpm-workspace.yaml` ya incluye `packages/*`.

| Paquete FlexiCMS | Servicio | Notas del contrato de referencia |
| --- | --- | --- |
| `@flexicms/storage-s3` | AWS S3 y servicios compatibles S3 (incluido R2 desde Node) | Bucket/config del SDK, ACL privada por defecto, `publicURL` opt-in, plugin `s3Storage` y `signedDownloads` implementados. |
| `@flexicms/storage-vercel-blob` | Vercel Blob | Token de server; client uploads quedan fuera del MVP. |
| `@flexicms/storage-azure` | Azure Blob Storage | Connection string/container; contenedores nuevos privados por defecto. |
| `@flexicms/storage-gcs` | Google Cloud Storage | Bucket y opciones del SDK; ACL acorde a configuración explícita. |
| `@flexicms/storage-uploadthing` | Uploadthing | Token/ACL; solo colecciones upload configuradas. |
| `@flexicms/storage-r2` | Cloudflare R2 binding en Workers | Adapter independiente del S3; experimental y solo runtime con binding nativo. |

#### Opciones específicas por provider

Las factories siguen el estilo de FlexiCMS y ocultan el SDK detrás de `UploadStorageAdapter`. Estas opciones guían las primeras versiones; no todas son comunes:

| Package | Options de referencia |
| --- | --- |
| `storage-s3` | Adapter directo: `bucket` (requerido), `config` (`S3ClientConfig`), `acl` (privado por defecto), `publicURL` opcional. Plugin `s3Storage`: `enabled`, `collections`, `bucket`, `config`, `acl`, `publicURL`, `useCompositePrefixes`, `signedDownloads`, y por colección `prefix`, `disablePayloadAccessControl`, `generateFileURL`, `signedDownloads`. S3-compatible admite `endpoint`, credentials y `forcePathStyle`. |
| `storage-vercel-blob` | `token`, `addRandomSuffix` (default `false`) y `cacheControlMaxAge` (default un año). En Functions el límite de body server-side puede ser 4.5 MB; client uploads se difieren. |
| `storage-azure` | `connectionString`, `baseURL`, `containerName`, `allowContainerCreate` (default `false`) y `containerAccess` (`private` por defecto). Chunked client uploads se difieren. |
| `storage-gcs` | `bucket`, `options` (incluye `projectId`/`apiEndpoint`) y ACL privada por defecto. |
| `storage-uploadthing` | `token` requerido, `acl` privado por defecto si el proveedor lo admite, `logLevel` y `fetch` opcionales. |
| `storage-r2` | `bucket` binding requerido del runtime Worker; no acepta credenciales S3 ni endpoint Node. |

R2 vía API S3 no requiere un paquete distinto: se configura `@flexicms/storage-s3` con endpoint S3-compatible, `region: 'auto'`, path-style cuando el proveedor lo requiera y una URL pública explícita si se desea acceso directo. `@flexicms/storage-r2` se reserva para Workers donde existe binding de bucket. No se presenta el endpoint API de R2 como URL de descarga pública.

### A5 — Package API y verificación

- **A5.1** Cada paquete exporta una factory idiomática, por ejemplo `s3StorageAdapter(options)`, que devuelve `UploadStorageAdapter`. El paquete S3 exporta además `s3Storage(options)` como plugin de configuración (A6).
- **A5.2** Tipos compartidos autoritativos pertenecen al core; tipos de options específicos al proveedor pertenecen al package. No hay dependencia runtime entre adapter y aplicación.
- **A5.3** La app/consumer declara solo los adapters usados con `workspace:*` y los consume por nombre; no se publican a npm en esta etapa.
- **A5.4** Cada paquete prueba `put/get/delete`, propagación de errores y traducción de opciones con SDK mock; integración real es opt-in con credenciales de entorno.
- **A5.5** Los defaults de ACL son privados. `storage-uploadthing` no hereda el default `public-read` de Payload; la exposición pública debe ser opt-in y compatible con la política de access control de FlexiCMS.

```ts
import { defineConfig } from './src/lib/flexi'
import { s3StorageAdapter } from '@flexicms/storage-s3'

export default defineConfig({
  collections: [
    {
      slug: 'media',
      upload: { adapter: s3StorageAdapter({ bucket: process.env.MEDIA_BUCKET! }) },
      fields: [],
    },
  ],
})
```

### A6 — Plugin `s3Storage` (paridad Payload)

- **A6.1** `@flexicms/storage-s3` exporta `s3Storage(options): FlexiCmsPlugin` y los tipos `S3StoragePluginOptions`/`S3StorageCollectionOptions`, reutilizando `s3StorageAdapter` sin duplicar cliente ni operaciones. El adapter directo sigue disponible.
- **A6.2** Opciones globales: `enabled?` (default `true`), `collections` (obligatorio; por slug `true`, `false` o `S3StorageCollectionOptions`), `bucket`, `config`, `acl`, `publicURL`, `useCompositePrefixes?`, `signedDownloads?`. Opciones por colección: `prefix?`, `disablePayloadAccessControl?`, `generateFileURL?`, `signedDownloads?` (sobrescribe la global; `false` la desactiva). `clientUploads` no está soportado y si se activa lanza error explícito.
- **A6.3** `enabled: false` devuelve la configuración recibida sin crear cliente ni validar bucket/opciones/colecciones. Si `collections` no tiene ningún slug activo, también es no-op sin crear cliente.
- **A6.4** Solo las colecciones seleccionadas se transforman, en copias inmutables que preservan fields, access, hooks, admin y el resto de `upload`. Cada slug activo debe existir; un slug inexistente o un `upload.adapter` preexistente produce error de configuración con el slug y sin secretos. Una colección sin `upload` recibe `upload` con el adapter (habilita uploads); `upload: true` se convierte en `{ adapter }` y un objeto `upload` se conserva y amplía.
- **A6.5** Mapeo de opciones: `prefix` → `upload.prefix`; `useCompositePrefixes` global → `upload.useCompositePrefixes`; `disablePayloadAccessControl` → `upload.disableAccessControl`; `generateFileURL` → `adapter.generateURL` por colección (recibe `{ collection, id, key, filename, prefix }`, con prioridad sobre `publicURL`); `signedDownloads` → `adapter.generateSignedURL`. `publicURL` y `generateFileURL` no sustituyen la ruta proxy salvo `disableAccessControl: true`.
- **A6.6** Una factory habilitada comparte una única instancia de adapter/cliente entre sus colecciones; diferentes buckets/config/`publicURL` requieren factories separadas. Varias factories pueden convivir con selecciones disjuntas.
- **A6.7** `signedDownloads` acepta `boolean | { expiresIn?, shouldUseSignedURL? }`; `expiresIn` default 3600 s. `shouldUseSignedURL` recibe `{ collection, filename, key, req }` y si devuelve `false` el serving sigue en streaming por el proxy. En el endpoint, tras validar `read`, una URL firmada responde `302` con `Cache-Control: no-store`; un filename no canónico responde `308` a la URL proxy canónica.
- **A6.8** Ejemplo y documentación en `packages/storage-s3/README.md`; el plugin se registra en `plugins: [...]` con la misma forma que `s3Storage` de Payload.

```ts
import { defineConfig } from '@flexicms/core/flexi'
import { s3Storage } from '@flexicms/storage-s3'

export default defineConfig({
  // ...
  collections: [Media, MediaWithPrefix],
  plugins: [
    s3Storage({
      collections: {
        media: true,
        'media-with-prefix': { prefix: 'my-prefix' },
        'media-with-presigned-downloads': {
          signedDownloads: {
            shouldUseSignedURL: ({ filename }) => filename.endsWith('.mp4'),
          },
        },
      },
      bucket: process.env.S3_BUCKET!,
      config: {
        credentials: {
          accessKeyId: process.env.S3_ACCESS_KEY_ID!,
          secretAccessKey: process.env.S3_SECRET_ACCESS_KEY!,
        },
        region: process.env.S3_REGION,
      },
    }),
  ],
})
```

## Criterios de aceptación (Definition of Done)

- [x] Contrato público `UploadStorageAdapter` con operaciones `put/get/delete` está definido/exportado; `get` devuelve un stream Web.
- [ ] Soportar fuentes `ReadableStream` en `put` como describe A1.3; actualmente el input es `UploadFileInput` con `Uint8Array`.
- [x] Adapter local funciona sin paquetes opcionales.
- [x] Selección per-collection y resolución completa de URL respetan access control: sin opt-in la URL es la ruta proxy protegida; con `disableAccessControl: true` y `generateURL` implementado, el proxy valida `read` y redirige `302`/`308` a la URL externa. Verificado en `test/core/integration/uploads-public-url-test.int.spec.ts`. La integración con adapters externos reales sigue pendiente.
- [x] `@flexicms/storage-s3` se crea según `A4`, sigue las convenciones workspace y tiene typecheck/tests; los demás paquetes oficiales siguen pendientes.
- [x] El paquete S3 soporta endpoints S3-compatible, con prueba de endpoint, `region: 'auto'` y path-style sin credenciales externas en CI. El adapter R2 Worker binding sigue pendiente.
- [x] Verificado con `@flexicms/storage-s3` que no se solicita ACL pública por defecto y que FlexiCMS deniega el serving antes de invocar `get`; los otros adapters se verificarán al implementarlos.
- [x] Plugin `s3Storage` implementado con selección por slug, opciones por colección, `enabled`, `useCompositePrefixes`, `generateFileURL`, `publicURL`, `disablePayloadAccessControl` y `signedDownloads`; tests en `test/plugins/storage-s3-plugin.unit.spec.ts` y `test/plugins/storage-s3.int.spec.ts` (`pnpm test:storage-s3`).
- [x] `signedDownloads` emite URLs S3 firmadas tras el access check con `shouldUseSignedURL`, `expiresIn`, `302`/`308` y fallback a streaming; el contrato `generateSignedURL` está documentado y probado.

## Fuera de alcance inicial

- `clientUploads`, chunked uploads, client-side direct URLs y auto-provision de buckets/containers.
- `alwaysInsertFields` y `clientCacheKey` de Payload; en FlexiCMS los campos de prefix se inyectan desde la config efectiva cuando hay prefixes.
- Publicación npm/dist, changesets y compatibilidad de adapters con versiones no fijadas del SDK.
- Adaptación de plugins para otros providers (`vercel-blob`, `gcs`, `azure`, `r2`, `uploadthing`); cada uno seguirá el patrón `s3Storage` cuando se implemente.
