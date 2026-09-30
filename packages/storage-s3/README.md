# @flexicms/storage-s3

Adapter de uploads para AWS S3 y servicios compatibles con la API S3, como Cloudflare R2 desde Node.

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
sin ello, FlexiCMS mantiene su ruta proxy protegida.
