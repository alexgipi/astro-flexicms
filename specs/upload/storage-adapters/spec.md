# Spec Storage Adapters — FlexiCMS

- **Referencia:** `docs/upload/storage-adapters.md` (Payload), adaptada al runtime y contrato de FlexiCMS.
- **Ámbito:** contrato de `UploadStorageAdapter`, configuración por colección y paquetes oficiales workspace `@flexicms/storage-*`.
- **Última actualización:** 2026-09-30
- **Estado:** implementación parcial. El contrato core, el storage local y `@flexicms/storage-s3` (AWS S3/S3-compatible) están implementados y probados. `get` devuelve un `ReadableStream`, pero `put` todavía recibe `UploadFileInput` con `Uint8Array`; los otros paquetes cloud siguen pendientes. `generateURL` se consume en runtime solo con `disableAccessControl: true` explícito.
- **Prerrequisitos:** `../spec.md` (Uploads), `../../local-api/spec.md`.
- **Decisión:** adapters externos son paquetes opt-in. El storage local predeterminado forma parte del core y no requiere paquete.

## Requisitos

### A1 — Contrato compartido del adapter

- **A1.1** El contrato autoritativo `UploadStorageAdapter` vive en `src/lib/flexi/types.ts` y se exporta junto a `defineConfig`. Los paquetes cumplen el contrato estructuralmente y no importan el runtime de la app.
- **A1.2** Cada instancia declara `name` y operaciones `put`, `get` y `delete`. El core construye una key estable y entrega la key al adapter; el adapter no muta el documento ni su access policy.
- **A1.3** `put` recibe collection, key, nombre original seguro, MIME verificado, tamaño y fuente binaria (`Uint8Array` o `ReadableStream<Uint8Array>`). Devuelve opcionalmente metadata del proveedor, nunca secretos.
- **A1.4** `get` devuelve un stream Web y headers opcionales (`contentType`, `contentLength`, `etag`, `lastModified`) para servir archivos sin exigir materialización completa en memoria.
- **A1.5** `delete` recibe collection y key y es idempotente. Errores de proveedor se propagan al ciclo de vida del core, que gestiona orden y logging como `../spec.md` U4.
- **A1.6** `generateURL?` puede proporcionar una URL de destino. Por defecto FlexiCMS utiliza su ruta proxy protegida; la URL externa solo reemplaza esa ruta con `disableAccessControl: true` explícito.
- **A1.7** Ningún adapter recibe `req.user`, cookies ni headers de sesión salvo una opción documentada y filtrada; no se envían cookies FlexiCMS a proveedores.
- **A1.8** Client uploads, signed URLs temporales y multipart/chunked upload del proveedor son capacidades opcionales futuras, no requisitos del contrato inicial.

Forma conceptual (nombres ilustrativos; el código final debe corresponder a estos datos):

```ts
interface UploadStorageAdapter {
  name: string
  put(args: PutUploadArgs): Promise<void>
  get(args: GetUploadArgs): Promise<StoredUpload | null>
  delete(args: DeleteUploadArgs): Promise<void>
  generateURL?(args: GenerateUploadURLArgs): string | Promise<string>
}
```

### A2 — Selección/configuración y coexistencia

- **A2.1** El adapter se configura por colección mediante `collection.upload.adapter`; si no se especifica, se usa el adapter local.
- **A2.2** Instalar/configurar un adapter solo afecta las colecciones que lo referencian. No se altera implícitamente `disableLocalStorage`, access, URL o límites globales.
- **A2.3** `enabled` opcional en las fábricas puede desactivar condicionalmente el adapter, pero la forma efectiva de desarrollo local es omitir `adapter` y usar el almacenamiento local. Un adapter desactivado no puede dejar una colección sin backend silenciosamente.
- **A2.4** `upload.prefix` es el prefix de colección y el campo opcional `prefix` del documento es el prefix de documento. El core los normaliza y compone antes de `put`; el adapter no vuelve a concatenarlos. Sin `useCompositePrefixes`, un document prefix igual al collection prefix o situado debajo de él en un límite de segmento (`collection/…`) se usa tal cual; los demás se anidan debajo del collection prefix. Con `useCompositePrefixes: true`, siempre se concatenan, aunque eso repita el collection prefix.
- **A2.4.1** Ejemplo con collection prefix `uploads`: document prefix `uploads/user-123` genera `uploads/user-123` por defecto y `uploads/uploads/user-123` con `useCompositePrefixes: true`; document prefix `user-123` genera `uploads/user-123` en ambos modos.
- **A2.4.2** El key resuelto que ya se persistió es la fuente de verdad para reads, URL, replace cleanup y delete. Cambiar prefixes no mueve objetos existentes; una migración de proveedor/rutas es una tarea separada. Al reemplazar, se escribe con la configuración actual y se limpia el key previo guardado.
- **A2.5** `bucket`, container, credentials, region, endpoint y opciones de SDK son específicos del proveedor y se validan en la factory del paquete; no forman parte de `UploadStorageAdapter`. `prefix` y `useCompositePrefixes` son opciones comunes de core.
- **A2.6** Un mismo proceso puede usar distintos adapters en colecciones diferentes. Cada documento guarda internamente el nombre del adapter y sus keys. Cambiar el adapter configurado para una colección no migra objetos; hasta completar una migración explícita, el core no debe enviar keys antiguas a un backend nuevo ni fingir que se migraron.

### A3 — Seguridad y serving

- **A3.1** Las operaciones `put/get/delete` reciben keys normalizadas, no rutas arbitrarias del cliente.
- **A3.2** `get` para la URL proxy siempre se invoca después de comprobar `read` en el documento upload.
- **A3.3** `generateURL`/acceso público se usa solo cuando la config lo autoriza y la colección permite omitir Access Control. Para recursos privados no se devuelve una URL pública persistente.
- **A3.4** Presigned URLs futuros tienen TTL limitado y solo se emiten tras access check. No se cachean como URL pública del documento.
- **A3.5** CORS/client direct uploads y headers externos se configuran por proveedor/origen; no se habilita `*` ni se exponen credenciales desde el server.

### A4 — Paquetes del monorepo

Cada package está bajo `packages/<adapter>/` y su `package.json` declara `name`, `version`, `private: true`, `type: 'module'`, `main`/`types`, `exports` (`types`/`import`/`default`) hacia `src/index.ts`, dependencies del SDK del proveedor y script `typecheck`. Cada uno tiene `tsconfig.json`; no requiere build/dist ni publicación npm en esta etapa. `pnpm-workspace.yaml` ya incluye `packages/*`.

| Paquete FlexiCMS | Servicio | Notas del contrato de referencia |
| --- | --- | --- |
| `@flexicms/storage-s3` | AWS S3 y servicios compatibles S3 (incluido R2 desde Node) | Bucket y configuración del SDK; soporte futuro de signed downloads. |
| `@flexicms/storage-vercel-blob` | Vercel Blob | Token de server; client uploads quedan fuera del MVP. |
| `@flexicms/storage-azure` | Azure Blob Storage | Connection string/container; contenedores nuevos privados por defecto. |
| `@flexicms/storage-gcs` | Google Cloud Storage | Bucket y opciones del SDK; ACL acorde a configuración explícita. |
| `@flexicms/storage-uploadthing` | Uploadthing | Token/ACL; solo colecciones upload configuradas. |
| `@flexicms/storage-r2` | Cloudflare R2 binding en Workers | Adapter independiente del S3; experimental y solo runtime con binding nativo. |

#### Opciones específicas por provider

Las factories siguen el estilo de FlexiCMS y ocultan el SDK detrás de `UploadStorageAdapter`. Estas opciones guían las primeras versiones; no todas son comunes:

| Package | Options de referencia |
| --- | --- |
| `storage-s3` | `bucket` (requerido), `config` (`S3ClientConfig`), `acl` (privado por defecto), `prefix`/`useCompositePrefixes` comunes. S3-compatible admite `endpoint`, credentials y `forcePathStyle`. |
| `storage-vercel-blob` | `token`, `addRandomSuffix` (default `false`) y `cacheControlMaxAge` (default un año). En Functions el límite de body server-side puede ser 4.5 MB; client uploads se difieren. |
| `storage-azure` | `connectionString`, `baseURL`, `containerName`, `allowContainerCreate` (default `false`) y `containerAccess` (`private` por defecto). Chunked client uploads se difieren. |
| `storage-gcs` | `bucket`, `options` (incluye `projectId`/`apiEndpoint`) y ACL privada por defecto. |
| `storage-uploadthing` | `token` requerido, `acl` privado por defecto si el proveedor lo admite, `logLevel` y `fetch` opcionales. |
| `storage-r2` | `bucket` binding requerido del runtime Worker; no acepta credenciales S3 ni endpoint Node. |

R2 vía API S3 no requiere un paquete distinto: se configura `@flexicms/storage-s3` con endpoint S3-compatible, `region: 'auto'`, path-style cuando el proveedor lo requiera y una URL pública explícita si se desea acceso directo. `@flexicms/storage-r2` se reserva para Workers donde existe binding de bucket. No se presenta el endpoint API de R2 como URL de descarga pública.

### A5 — Package API y verificación

- **A5.1** Cada paquete exporta una factory idiomática, por ejemplo `s3StorageAdapter(options)`, que devuelve `UploadStorageAdapter`.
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

## Criterios de aceptación (Definition of Done)

- [x] Contrato público `UploadStorageAdapter` con operaciones `put/get/delete` está definido/exportado; `get` devuelve un stream Web.
- [ ] Soportar fuentes `ReadableStream` en `put` como describe A1.3; actualmente el input es `UploadFileInput` con `Uint8Array`.
- [x] Adapter local funciona sin paquetes opcionales.
- [x] Selección per-collection y resolución completa de URL respetan access control: sin opt-in la URL es la ruta proxy protegida; con `disableAccessControl: true` y `generateURL` implementado, el proxy valida `read` y redirige `302`/`308` a la URL externa. Verificado en `test/core/integration/uploads-public-url-test.int.spec.ts`. La integración con adapters externos reales sigue pendiente.
- [x] `@flexicms/storage-s3` se crea según `A4`, sigue las convenciones workspace y tiene typecheck/tests; los demás paquetes oficiales siguen pendientes.
- [x] El paquete S3 soporta endpoints S3-compatible, con prueba de endpoint, `region: 'auto'` y path-style sin credenciales externas en CI. El adapter R2 Worker binding sigue pendiente.
- [x] Verificado con `@flexicms/storage-s3` que no se solicita ACL pública por defecto y que FlexiCMS deniega el serving antes de invocar `get`; los otros adapters se verificarán al implementarlos.

## Fuera de alcance inicial

- `clientUploads`, chunked uploads, signed downloads, client-side direct URLs y auto-provision de buckets/containers.
- Publicación npm/dist, changesets y compatibilidad de adapters con versiones no fijadas del SDK.
- Plugins globales que reconfiguran varias colecciones no forman parte de esta spec de adapters; la infraestructura y el wrapper multi-colección S3 se especifican por separado en [`specs/plugins`](../../plugins/spec.md) y [`specs/plugins/storage-s3`](../../plugins/storage-s3/spec.md). El adapter sigue configurándose en `upload` de cada colección.
