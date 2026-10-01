# Spec Plugin Storage S3 — FlexiCMS

- **Referencia:** `../../../docs/plugins/storage-adapters.md` y Payload `../../../docs/plugins/overview.mdx`; adapter existente `packages/storage-s3/`.
- **Ámbito:** wrapper de configuración multi-colección en el paquete S3 existente. No vuelve a especificar el adapter `put/get/delete`.
- **Última actualización:** 2026-09-30
- **Estado:** pendiente; existe `s3StorageAdapter(options)` y el sistema de plugins está disponible, pero falta el wrapper `s3Storage`.
- **Depende de:** [`../spec.md`](../spec.md), [`../../upload/storage-adapters/spec.md`](../../upload/storage-adapters/spec.md).

## Contexto

El package `@flexicms/storage-s3` ya exporta `s3StorageAdapter`, una instancia asignable a `collection.upload.adapter`. Esta spec define una API de conveniencia inspirada en el plugin storage-s3 de Payload para aplicar ese adapter a varias colecciones desde el nuevo sistema de plugins.

El paquete seguirá sirviendo directamente como adapter. Usar el plugin es optativo y no modifica colecciones no incluidas en su selección.

## API propuesta

```ts
import { s3Storage } from '@flexicms/storage-s3'

defineConfig({
  // ...
  plugins: [
    s3Storage({
      bucket: process.env.MEDIA_BUCKET!,
      config: { region: process.env.AWS_REGION },
      collections: { media: true, documents: true },
    }),
  ],
})
```

La firma es propuesta contractual para FlexiCMS; no reutiliza `buildConfig`, el plugin Payload ni sus opciones `disableLocalStorage`/`clientUploads`.

## Requisitos

### S3P1 — Selección y configuración

- **S3P1.1** `s3Storage(options)` devuelve un `FlexiCmsPlugin` síncrono y usa internamente `s3StorageAdapter` ya existente.
- **S3P1.2** Las opciones extienden la configuración de `s3StorageAdapter` con `collections: Record<string, boolean>` y `enabled?: boolean` (default `true`).
- **S3P1.3** Solo slugs con valor `true` se modifican. `false` y las colecciones no listadas quedan intactas; no existe modo implícito “todas las colecciones”.
- **S3P1.4** Cada slug activado debe corresponder a una colección existente. Un slug faltante produce error de configuración identificable, no se ignora.
- **S3P1.5** Si `enabled: false`, el plugin devuelve la config recibida sin crear cliente S3 ni validar credenciales/bucket.
- **S3P1.6** Una factory por plugin comparte una instancia de adapter/client entre sus colecciones seleccionadas. Varios buckets requieren factories separadas.

### S3P2 — Transformación y conflictos

- **S3P2.1** El plugin copia las colecciones afectadas y sus objetos `upload`, asignando el adapter sin borrar `imageSizes`, `adminThumbnail`, `mimeTypes`, `prefix`, access ni otras opciones existentes.
- **S3P2.2** Si una colección objetivo ya tiene un adapter distinto, la factory falla por defecto en lugar de reemplazar el storage silenciosamente. No se añade override de migración en la primera versión.
- **S3P2.3** Colecciones seleccionadas sin `upload` reciben configuración `upload` con el adapter S3 y conservan intactos sus fields/access.
- **S3P2.4** El plugin no modifica `disableAccessControl`, la política ACL del adapter, la URL pública ni las credenciales.
- **S3P2.5** Errores de config reportan el slug afectado y no incluyen secretos.

### S3P3 — Seguridad y compatibilidad

- **S3P3.1** Las operaciones de acceso a objetos y metadata mantienen el contrato ya definido en `../../upload/storage-adapters/spec.md`.
- **S3P3.2** `publicURL` sigue siendo opt-in; el core solo deriva a URL externa con `disableAccessControl: true`, conforme al contrato de uploads.
- **S3P3.3** El plugin no añade URLs públicas ni ACL pública y no serializa opciones sensibles al Admin o a respuestas REST.
- **S3P3.4** El API directo `s3StorageAdapter` sigue funcionando aunque no se configure plugin alguno.

### S3P4 — Pruebas y consumo

- **S3P4.1** Tests cubren selección parcial, disabled, slug inexistente, conflicto, preservación de upload config, client compartido y composición con otro plugin.
- **S3P4.2** La conformidad del adapter sigue cubierta por `pnpm test:storage-s3`; el plugin tiene tests específicos de configuración.
- **S3P4.3** README muestra tanto uso directo del adapter como el wrapper plugin y deja claros los límites de `publicURL`.

## Criterios de aceptación (Definition of Done)

- [ ] `s3Storage` se exporta desde `@flexicms/storage-s3` y retorna un plugin del core.
- [ ] Solo transforma las colecciones seleccionadas y no pierde configuración preexistente.
- [ ] `enabled: false`, slugs inválidos y conflictos de adapter tienen conducta explícita y tests.
- [ ] No se cambian Access Control, ACLs ni exposición pública implícitamente.
- [ ] Se conserva el API directo `s3StorageAdapter` y su suite de conformidad.
- [ ] Typecheck del paquete y raíz, tests del plugin, tests de uploads y build pasan.

## Fuera de alcance

- Cambiar proveedor o migrar objetos existentes.
- Per-collection bucket/client overrides; usar factories separadas.
- Uploads directos del cliente, signed downloads, `disableLocalStorage`, multipart y client uploads.
- Cambios al contrato base de `UploadStorageAdapter`.
