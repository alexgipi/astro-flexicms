# Tasks Storage Adapters — FlexiCMS

Checklist para `storage-adapters/spec.md`. El core y adapter local se rastrean en `../tasks.md`.

- **Última actualización:** 2026-12-27
- **Estado:** contrato `UploadStorageAdapter`, storage local y `@flexicms/storage-s3` (AWS S3/S3-compatible, adapter directo y plugin `s3Storage` con `signedDownloads`) están implementados y verificados. La suite reutilizable (`scripts/lib/upload-conformance.ts`) cubre el ciclo del adapter S3 contra una API S3 mockeada; `generateURL` sigue bajo opt-in explícito (`pnpm test:uploads:public-url`). Los otros adapters cloud y `put` con `ReadableStream` siguen pendientes.

## Fase 1 — Contrato

- [x] Definir/exportar `UploadStorageAdapter` y sus tipos públicos en core.
- [ ] Añadir soporte de fuentes `ReadableStream` para `put`; el input actual es `UploadFileInput` con `Uint8Array`. `get` ya devuelve `ReadableStream`; S3 ya prueba metadata y errores. `generateURL` está conectado al runtime (A3.3), con `string | Promise<string>` y cache por clave.
- [x] Integrar adapter local como default sin depender de los packages externos.
- [x] Añadir tests de conformidad del contrato adapter: suite reutilizable `runUploadConformance` en `scripts/lib/upload-conformance.ts`, ejecutada en `pnpm test:uploads:conformance` contra el storage local y un adapter externo en memoria (52/52). Cubre store/read/serving, bytes y `contentType`, `storageKey` no expuesto, prefijos, replace con limpieza, `removeUploadFile`, borrado en cascada, idempotencia ante objetos ausentes, guarda de adapter ajeno y contrato de `generateURL` incluido su consumo en runtime solo con opt-in. Cada package externo debe ejecutarla con su propia suite de mocks (Fase 4).
- [x] Verificar el consumo de `generateURL` en runtime con opt-in explícito (`pnpm test:uploads:public-url`): `string` y `Promise<string>`, original y variantes, `302`/`308` en el proxy, `403` previo con `read` denegado y fallback a la ruta proxy.
- [x] Ampliar el contrato con `generateSignedURL?` opcional y consumirlo en `serveUploadFile` solo tras el access check (`302` a URL firmada, `308` a URL canónica, fallback a streaming).

## Fase 2 — Monorepo y S3

- [x] Crear `packages/storage-s3` como `@flexicms/storage-s3` con factory y options de AWS SDK v3.
- [x] Implementar `put/get/delete`, bucket/region/endpoint/credentials y soporte de S3-compatible.
- [x] Comprobar la configuración para R2 vía S3 API con endpoint simulado, `region: 'auto'` y path-style; sin credenciales externas en CI.
- [x] Añadir dependencia `workspace:*`, exports TS source, `typecheck` y tests.
- [x] Exportar plugin `s3Storage(options)` compatible con Payload: `enabled`, `collections` (`true`/objeto por slug), `prefix`, `disablePayloadAccessControl`, `generateFileURL`, `useCompositePrefixes`, `publicURL`, `acl`, `config`, `bucket` y `signedDownloads` global/por colección; `clientUploads` con error explícito.
- [x] Transformación inmutable por colección: crear `upload` si falta, convertir `upload: true`, preservar opciones existentes, compartir adapter/cliente por factory y rechazar slugs inexistentes o adapters preexistentes.
- [x] Implementar `signedDownloads` S3 con `@aws-sdk/s3-request-presigner`, `expiresIn` (default 3600) y filtro `shouldUseSignedURL({ collection, filename, key, req })`.

## Fase 3 — Providers restantes

- [ ] `@flexicms/storage-vercel-blob` (`@vercel/blob`).
- [ ] `@flexicms/storage-gcs` (`@google-cloud/storage`).
- [ ] `@flexicms/storage-azure` (`@azure/storage-blob`).
- [ ] `@flexicms/storage-r2` (Cloudflare R2 Workers binding).
- [ ] `@flexicms/storage-uploadthing` (Uploadthing).

Cada package obtiene sus credentials de options/entorno del consumidor; no guardar secretos en config serializada al Admin.

## Fase 4 — Integración y verificación

- [x] Probar `put/get/delete` del adapter S3 y route proxy; se verifica que access denegado no invoca `get`. La suite `runUploadConformance` cubre el ciclo completo vía runtime y los guards de `storageAdapter`.
- [x] Probar errores del proveedor S3; ausencia de objeto, delete idempotente y URL directa opt-in en `pnpm test:storage-s3` y `pnpm test:uploads:public-url`.
- [x] Probar el plugin `s3Storage` en configuración (`test/plugins/storage-s3-plugin.unit.spec.ts`) y en runtime con `signedDownloads` (`test/plugins/storage-s3.int.spec.ts`): selección, opciones por colección, `enabled: false`, errores, inmutabilidad, composición, URLs firmadas y access denegado.
- [x] Ejecutar typecheck del package S3, typecheck raíz y sus tests. El build se valida en esta fase.
- [x] Documentar configuración e integración S3 en `packages/storage-s3/README.md` (adapter directo, plugin estilo Payload, `signedDownloads`, `generateFileURL`/`publicURL`); documentar los demás providers al implementarlos.
