# Plan Storage Adapters — FlexiCMS

Plan de implementación de `spec.md`, separado del pipeline core de uploads.

- **Última actualización:** 2026-12-27
- **Estado:** contrato `UploadStorageAdapter`, storage local y `@flexicms/storage-s3` (AWS S3/S3-compatible, adapter directo y plugin `s3Storage` con `signedDownloads`) están implementados y verificados. La suite reutilizable (`scripts/lib/upload-conformance.ts`) cubre el ciclo del adapter S3 contra una API S3 mockeada; `generateURL` sigue bajo opt-in explícito (`pnpm test:uploads:public-url`) y `generateSignedURL` tras access check. Los otros adapters cloud y `put` con `ReadableStream` siguen pendientes.

## Estado actual

- El monorepo pnpm ya incluye `packages/*` y hay paquetes workspace de email que sirven de referencia.
- El core declara y exporta `UploadStorageAdapter` en `src/lib/flexi/types.ts`; `put/get/delete`, `generateURL?` y `generateSignedURL?` forman parte del contrato. `generateURL` se consume en runtime solo con `disableAccessControl: true`, tanto en el original como en variantes; el proxy redirige con `302`/`308` tras validar el access `read`. `generateSignedURL` se consume en `serveUploadFile` tras validar `read`.
- El adapter local y el ciclo básico de objetos viven en core como default; no crear un package artificial para el filesystem.
- La implementación actual usa `Uint8Array` como input de archivo; el soporte end-to-end de streams que describe la spec no está completado.
- `packages/storage-s3` implementa `@flexicms/storage-s3`, basado en AWS SDK v3 + `@aws-sdk/s3-request-presigner`. Exporta `s3StorageAdapter(options)` (adapter directo) y `s3Storage(options)` (plugin de configuración compatible con Payload: `collections` por slug con `prefix`, `disablePayloadAccessControl`, `generateFileURL`, `signedDownloads`, `enabled`, `useCompositePrefixes`, `bucket`, `config`, `acl`, `publicURL`).
- El plugin compartido usa una única instancia de cliente/adapter por factory, rechaza `clientUploads` explícitamente y mantiene `generateFileURL`/`publicURL` bajo los guards de access control del core.

## Enfoque

1. **Completado parcialmente:** contrato público `UploadStorageAdapter` y operaciones `put/get/delete` existen; `put` aún no acepta streams. La validación del contrato ya no está pendiente: `runUploadConformance` (`scripts/lib/upload-conformance.ts`) también se ejecuta contra S3 simulado desde `pnpm test:storage-s3` y es el punto de entrada para cualquier package nuevo.
2. **Completado:** storage local implementado en core como default, verificado con la misma suite de conformidad.
3. **Completado para S3:** `@flexicms/storage-s3` tiene adapter directo, plugin `s3Storage` estilo Payload, URLs firmadas (`signedDownloads`) y tests de configuración/runtime; quedan los demás providers.
4. **Parcial:** S3 está registrado como dependencia `workspace:*` y tiene typecheck/tests; registrar los otros packages cuando se implementen.
5. **Completado para S3:** `generateURL` bajo opt-in y `generateSignedURL` tras access check; falta verificarlo con adapters externos reales.
6. **Parcial:** S3 está implementado y probado con SDK real contra un endpoint S3 simulado. Siguen pendientes los otros providers; sus SDK tests usarán mocks y las integraciones reales serán opt-in por credenciales de entorno.

## Prioridad sugerida

1. `@flexicms/storage-vercel-blob` y `@flexicms/storage-gcs`.
2. `@flexicms/storage-azure`.
3. `@flexicms/storage-r2` (runtime Workers específico) y `@flexicms/storage-uploadthing`.

El orden no implica que cada package tenga que bloquear el release del core; el adapter local permite usar uploads sin instalar ninguno.

## Riesgos

- Diferentes SDK tienen APIs de streaming, URL pública y borrado distintas; no filtrarlas al contrato común.
- Presigned URLs o URLs directas pueden evadir Access Control si se convierten en el `url` público por defecto; el core mantiene la ruta proxy y solo redirige tras `read` salvo opt-in explícito.
- `clientUploads` requiere flujo cliente/CORS y sigue fuera de alcance; el plugin falla explícitamente si se solicita.
- Paquetes consumiendo TS fuente necesitan funcionar con el resolver Astro/Vite; mantener scripts `typecheck` aislados.
- R2 tiene dos modos distintos: endpoint S3 desde Node vs binding de Workers; documentarlos y testearlos como adapters separados.
