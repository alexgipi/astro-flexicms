# @flexicms/storage-s3

Adapter de uploads para AWS S3 y servicios compatibles con la API S3, como Cloudflare R2 desde Node.

## Plugin `s3Storage` (estilo Payload)

Uso recomendado para aplicar un mismo bucket/config a varias colecciones desde `plugins`:

```ts
import { defineConfig } from '@flexicms/core/flexi';
import { s3Storage } from '@flexicms/storage-s3';

export default defineConfig({
  // ...
  collections: [media, mediaWithPrefix],
  plugins: [
    s3Storage({
      enabled: Boolean(process.env.S3_BUCKET), // default true
      collections: {
        media: true,
        'media-with-prefix': { prefix: 'my-prefix' },
        'media-with-presigned-downloads': {
          signedDownloads: {
            shouldUseSignedURL: ({ filename }) => filename.endsWith('.mp4'),
          },
        },
        // R2/CDN con acceso directo opt-in:
        // 'media-public': {
        //   disablePayloadAccessControl: true,
        //   generateFileURL: ({ filename, prefix }) =>
        //     `${process.env.R2_PUBLIC_URL}/${prefix ? `${prefix}/` : ''}${filename}`,
        // },
      },
      bucket: process.env.S3_BUCKET!,
      config: {
        credentials: {
          accessKeyId: process.env.S3_ACCESS_KEY_ID!,
          secretAccessKey: process.env.S3_SECRET_ACCESS_KEY!,
        },
        region: process.env.S3_REGION,
        // endpoint, forcePathStyle, etc. para S3-compatible/R2
      },
    }),
  ],
});
```

Opciones del plugin:

- `enabled?: boolean` (default `true`). Deshabilitado devuelve la configuración intacta sin crear cliente S3 ni validar bucket/colecciones.
- `collections: Record<string, boolean | { prefix?, disablePayloadAccessControl?, generateFileURL?, signedDownloads? }>`. Solo los slugs activos se transforman; deben existir y no tener ya un `upload.adapter`. `false` y las colecciones no listadas quedan intactas. Una colección sin `upload` se habilita con S3; `upload: true` y objetos `upload` existentes se conservan.
- `bucket` (requerido), `config` (`S3ClientConfig`), `acl` (privado por defecto), `publicURL?`. Una factory comparte un cliente entre sus colecciones; otro bucket/config/`publicURL` requiere otra factory.
- `useCompositePrefixes?: boolean` aplica la composición de prefixes a las colecciones seleccionadas.
- `signedDownloads?: boolean | { expiresIn?, shouldUseSignedURL? }` global o por colección (override). `expiresIn` default 3600 s; `shouldUseSignedURL({ collection, filename, key, req })` filtra qué archivos usan URL firmada. Si devuelve `false` se sirve en streaming por el proxy. El endpoint valida `read` antes de responder `302` a la URL firmada.
- `disablePayloadAccessControl` se mapea a `upload.disableAccessControl`; `generateFileURL` recibe `{ collection, id, key, filename, prefix }` y genera `adapter.generateURL`.
- `clientUploads` todavía no está soportado: si se activa, lanza un error explícito.

Alternativa por colección (adapter directo):

```ts
import { defineConfig } from './src/lib/flexi';
import { s3StorageAdapter } from '@flexicms/storage-s3';

export default defineConfig({
  collections: [
    {
      slug: 'media',
      upload: {
        adapter: s3StorageAdapter({
          bucket: process.env.MEDIA_BUCKET!,
          config: { region: process.env.AWS_REGION },
        }),
      },
      fields: [],
    },
  ],
});
```

Para S3-compatible se configura `config.endpoint` y, cuando el proveedor lo requiere,
`config.forcePathStyle: true`. Para R2 vía API S3 se puede usar `region: 'auto'`; las
credenciales se proporcionan con las opciones del SDK o su cadena estándar de entorno.

El adapter no configura ACL pública por defecto. `publicURL` es opcional y solo expone una
URL directa cuando la colección también opta explícitamente por `disableAccessControl: true`;
sin ello, FlexiCMS mantiene su ruta proxy protegida. Las URLs firmadas (`signedDownloads`)
se emiten solo tras el access check y no se guardan como `url` persistente del documento.
