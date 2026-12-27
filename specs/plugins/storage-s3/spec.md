# Spec Plugin Storage S3 — FlexiCMS

- **Referencia:** [`../../../docs/upload/storage-adapters.md`](../../../docs/upload/storage-adapters.md) (secciones *S3 Storage*, *Prefix Composition*, *Payload Access Control* y *Custom Storage Adapters*), [`../../../docs/plugins/overview.mdx`](../../../docs/plugins/overview.mdx); adapter existente [`packages/storage-s3/`](../../../packages/storage-s3/).
- **Ámbito:** wrapper de configuración multi-colección en el paquete `@flexicms/storage-s3`. No vuelve a especificar el adapter `put/get/delete` ni el runtime de uploads.
- **Última actualización:** 2026-12-27
- **Estado:** pendiente; existe `s3StorageAdapter(options)` y el sistema de plugins está disponible, pero falta el wrapper `s3Storage`. Spec revisada contra el contrato real de plugins y uploads.
- **Depende de:** [`../spec.md`](../spec.md) (sistema de plugins), [`../../upload/storage-adapters/spec.md`](../../upload/storage-adapters/spec.md) y [`../../upload/spec.md`](../../upload/spec.md).

## Contexto

`@flexicms/storage-s3` ya exporta `s3StorageAdapter(options)`, una instancia asignable a `collection.upload.adapter`. Esta spec define `s3Storage(options)`, un plugin de configuración síncrono que aplica un mismo adapter S3 a varias colecciones seleccionadas por slug desde `plugins: [...]`, inspirado en `s3Storage` de Payload pero adaptado a FlexiCMS.

El paquete seguirá sirviendo directamente como adapter. Usar el plugin es optativo y no modifica colecciones no incluidas en su selección.

### Equivalencias con la documentación de Payload

- **`disableLocalStorage`:** no existe en FlexiCMS. El storage local es el default implícito y asignar `upload.adapter` hace que la colección use S3.
- **`prefix`, `useCompositePrefixes`, `disableAccessControl`, `imageSizes`, `mimeTypes`, `adminThumbnail`:** pertenecen a `collection.upload`; el plugin no los duplica ni los ofrece por colección, solo los preserva.
- **`disablePayloadAccessControl` / `generateFileURL`:** en FlexiCMS equivalen a `upload.disableAccessControl: true` + `adapter.generateURL`, que `s3StorageAdapter` genera con `publicURL`. `publicURL` es una opción de la factory (un bucket/CDN por factory); no se expone `generateFileURL` por colección.
- **`clientUploads`, `signedDownloads`:** fuera de alcance en esta versión, igual que en el contrato de uploads de FlexiCMS.

## API propuesta

```ts
import { defineConfig } from '@flexicms/core/flexi'
import { s3Storage } from '@flexicms/storage-s3'

export default defineConfig({
  // ...
  collections: [
    { slug: 'media', upload: true, fields: [] },
    { slug: 'documents', upload: { prefix: 'documents' }, fields: [] },
  ],
  plugins: [
    s3Storage({
      bucket: process.env.MEDIA_BUCKET!,
      config: { region: process.env.AWS_REGION },
      collections: {
        media: true,
        documents: true,
        drafts: false,
      },
    }),
  ],
})
```

```ts
export interface S3StoragePluginOptions extends S3StorageAdapterOptions {
  /** Default `true`. Deshabilitado no transforma ni valida nada. */
  enabled?: boolean
  /** Selección explícita por slug: solo los valores `true` se transforman. */
  collections: Record<string, boolean>
}

export function s3Storage(options: S3StoragePluginOptions): FlexiCmsPlugin
```

La firma es contractual para FlexiCMS; no reutiliza `buildConfig` ni las opciones `disableLocalStorage`, `clientUploads` o `signedDownloads` del plugin Payload.

## Requisitos

### S3P1 — API, selección y configuración

- **S3P1.1** `@flexicms/storage-s3` exporta `s3Storage(options)` devolviendo un `FlexiCmsPlugin` síncrono y el tipo `S3StoragePluginOptions`. Mantiene sin cambios las exportaciones existentes `s3StorageAdapter` y `S3StorageAdapterOptions`.
- **S3P1.2** `S3StoragePluginOptions` extiende `S3StorageAdapterOptions` (`bucket` requerido, `config?`, `acl?`, `publicURL?`) con `collections: Record<string, boolean>` (obligatorio) y `enabled?: boolean` (default `true`). Si `enabled` es `true` y `collections` falta o no es un objeto, falla con error de configuración.
- **S3P1.3** Solo los slugs con valor `true` se transforman. Los valores `false` no se validan ni modifican, y las colecciones no listadas quedan intactas. No existe modo implícito “todas las colecciones”.
- **S3P1.4** Cada slug activado debe corresponder a una colección existente y esa colección debe ser de uploads (`upload: true` o `upload` objeto). Un slug inexistente o una colección sin `upload` producen un error de configuración que identifica el slug; no se ignoran ni habilitan uploads implícitamente.
- **S3P1.5** Si `enabled: false`, el plugin devuelve la configuración recibida sin modificarla, sin crear cliente S3 ni validar `collections`, bucket u otras opciones.
- **S3P1.6** Si `enabled` es `true` pero ningún slug es `true` (objeto vacío o todo `false`), el plugin devuelve la configuración sin modificarla y sin crear adapter ni cliente S3; así se permite activación condicional por entorno o por colección.
- **S3P1.7** Una factory habilitada crea una única instancia de adapter (`s3StorageAdapter`) y un único `S3Client` compartido entre sus colecciones seleccionadas. Varios buckets, configuraciones o `publicURL` requieren factories separadas. Dos factories pueden convivir si sus selecciones son disjuntas; una selección solapada falla según S3P2.3.
- **S3P1.8** El paquete reutiliza `s3StorageAdapter` sin duplicar cliente ni operaciones. La dependencia del contrato de plugins (`FlexiCmsPlugin`) es solo de tipos; no importa el runtime de la app.

### S3P2 — Transformación, inmutabilidad y conflictos

- **S3P2.1** El plugin devuelve una configuración nueva y un array de colecciones nuevo sin mutar la configuración recibida, sus colecciones ni sus objetos `upload`. Solo las colecciones seleccionadas se reemplazan por copias transformadas.
- **S3P2.2** Para cada colección seleccionada se conserva toda su configuración (fields, access, hooks, admin, labels, etc.) y su configuración de upload:
  - `upload: true` se transforma en `{ adapter }`.
  - `upload: { ... }` se transforma en `{ ...upload, adapter }`, preservando `staticDir`, `prefix`, `useCompositePrefixes`, `filesRequiredOnCreate`, `mimeTypes`, `imageSizes`, `adminThumbnail`, `displayPreview`, `bulkUpload`, `hideFileInputOnCreate`, `hideRemoveFile`, `disableAccessControl`, `crop`, `pasteURL` y cualquier propiedad futura.
  - Sin `upload` se rechaza según S3P1.4.
- **S3P2.3** Si una colección objetivo ya tiene `upload.adapter` definido, la composición falla con un error de configuración que identifica el slug, en lugar de reemplazarlo silenciosamente. Se rechaza cualquier adapter preexistente, incluso otra instancia con `name: 's3'` (el runtime solo compara el nombre del adapter y no puede detectar un bucket distinto). No se añade opción de override/migración en la primera versión.
- **S3P2.4** El plugin no cambia `disableAccessControl`, la política ACL del adapter, `publicURL`, `prefix`, `useCompositePrefixes`, `imageSizes`, `mimeTypes` ni credentials/`config`. Tampoco añade campos, colecciones, rutas, endpoints ni UI Admin.
- **S3P2.5** Los errores de configuración identifican el slug afectado cuando aplica y no incluyen secretos (por ejemplo `config.credentials`). Errores de validación del adapter (como `bucket` vacío) se propagan sin exponer valores sensibles.

### S3P3 — Seguridad y compatibilidad

- **S3P3.1** Las operaciones `put/get/delete` y la metadata de objetos mantienen exactamente el contrato de [`../../upload/storage-adapters/spec.md`](../../upload/storage-adapters/spec.md); el plugin no envuelve ni altera el adapter.
- **S3P3.2** `publicURL` sigue siendo opt-in: el core solo deriva a URL externa cuando la colección ya declara `disableAccessControl: true`, conforme a U6.3/A3.3 del contrato de uploads. El plugin nunca activa `disableAccessControl`; sin ese opt-in, `publicURL` no sustituye la ruta proxy protegida.
- **S3P3.3** El plugin no añade ACL pública, URLs públicas ni serializa opciones sensibles al Admin o a respuestas REST, y no crea superficies nuevas que puedan exponer `config.credentials`.
- **S3P3.4** El API directo `s3StorageAdapter` sigue funcionando sin configurar plugin alguno y conserva su suite de conformidad.
- **S3P3.5** El plugin compone con otros plugins de configuración: preserva los cambios acumulados por plugins previos y el resultado sigue cumpliendo el contrato del pipeline síncrono.

### S3P4 — Pruebas y documentación

- **S3P4.1** Tests unitarios de configuración, sin S3 real, cubren: selección parcial, valores `false` y colecciones no listadas intactas, `enabled: false`, selección vacía, `collections` inválido/missing, slug inexistente, colección sin `upload`, transformación de `upload: true` y de `upload` objeto preservando opciones, conflicto con adapter preexistente (incluido `name: 's3'`), inmutabilidad de entrada, instancia de adapter compartida entre colecciones seleccionadas, factories separadas con clientes distintos, composición con otro plugin, errores sin secretos y `validateConfig` aceptando la configuración efectiva.
- **S3P4.2** La suite `pnpm test:storage-s3` cubre el adapter (conformidad y runtime actuales en `test/plugins/storage-s3.int.spec.ts`) y los tests del plugin (`test/plugins/storage-s3-plugin.unit.spec.ts` o equivalente).
- **S3P4.3** El README de `packages/storage-s3/README.md` documenta uso directo del adapter y uso como plugin, selección, errores (slug inexistente, colección no upload, conflicto), una factory por bucket y los límites de `publicURL`/`disableAccessControl`.
- **S3P4.4** Pasan el typecheck del paquete y de la raíz, `pnpm test:storage-s3`, `pnpm test:uploads`, `pnpm test:plugins` y `pnpm build`.

## Criterios de aceptación (Definition of Done)

- [ ] `s3Storage` y `S3StoragePluginOptions` se exportan desde `@flexicms/storage-s3`, reutilizan `s3StorageAdapter` y retornan un `FlexiCmsPlugin`.
- [ ] Solo transforma las colecciones seleccionadas con `upload` habilitado, conserva toda la configuración preexistente de colección/upload y no muta la entrada.
- [ ] `enabled: false` y la selección vacía no crean cliente S3; `collections` inválido, slugs inexistentes, colecciones sin `upload` y conflictos de adapter tienen errores explícitos con tests.
- [ ] No se cambian Access Control, ACLs, `publicURL`, prefixes ni exposición pública implícitamente; no se habilitan uploads por side effect.
- [ ] Se conserva el API directo `s3StorageAdapter` y su suite de conformidad; la suite de storage-s3 también ejecuta los tests del plugin.
- [ ] README actualizado, typecheck del paquete y raíz, tests del plugin, tests de uploads/plugins y build pasan.

## Fuera de alcance

- Cambiar proveedor o migrar objetos/rutas existentes.
- Opciones por colección en el plugin (objetos en `collections`), buckets/clientes/`publicURL` por colección; usar factories separadas o configurar `collection.upload`.
- Habilitar uploads implícitamente en colecciones sin `upload`.
- Uploads directos del cliente, signed downloads, `disableLocalStorage`, multipart y client uploads.
- Cambios al contrato base de `UploadStorageAdapter` o al runtime de uploads.
- Otros adaptadores de storage (`@flexicms/storage-gcs`, `-azure`, `-r2`, `-uploadthing`, etc.).
