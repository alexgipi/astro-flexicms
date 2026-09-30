# Plan Storage Adapters — FlexiCMS

Plan de implementación de `spec.md`, separado del pipeline core de uploads.

- **Última actualización:** 2026-09-30
- **Estado:** contrato `UploadStorageAdapter`, storage local y `@flexicms/storage-s3` (AWS S3/S3-compatible) están implementados y verificados. La suite reutilizable (`scripts/lib/upload-conformance.ts`) cubre el ciclo del adapter S3 contra una API S3 mockeada; `generateURL` sigue bajo opt-in explícito (`pnpm test:uploads:public-url`). Los otros adapters cloud y `put` con `ReadableStream` siguen pendientes.

## Estado actual

- El monorepo pnpm ya incluye `packages/*` y hay paquetes workspace de email que sirven de referencia.
- El core declara y exporta `UploadStorageAdapter` en `src/lib/flexi/types.ts`; `put/get/delete` ya forman parte del contrato. `generateURL?` (`string | Promise<string>`) se consume en runtime solo con `disableAccessControl: true`, tanto en el original como en variantes; el proxy redirige con `302`/`308` tras validar el access `read`.
- El adapter local y el ciclo básico de objetos viven en core como default; no crear un package artificial para el filesystem.
- La implementación actual usa `Uint8Array` como input de archivo; el soporte end-to-end de streams que describe la spec no está completado.
- `packages/storage-s3` implementa `@flexicms/storage-s3`, basado en AWS SDK v3. Acepta opciones del cliente para endpoint S3-compatible y permite `publicURL` solo como capacidad opt-in.

## Enfoque

1. **Completado parcialmente:** contrato público `UploadStorageAdapter` y operaciones `put/get/delete` existen; `put` aún no acepta streams. La validación del contrato ya no está pendiente: `runUploadConformance` (`scripts/lib/upload-conformance.ts`) también se ejecuta contra S3 simulado desde `pnpm test:storage-s3` y es el punto de entrada para cualquier package nuevo.
2. **Completado:** storage local implementado en core como default, verificado con la misma suite de conformidad.
3. **Parcial:** `@flexicms/storage-s3` ya tiene factory y options específicas; quedan los demás providers.
4. **Parcial:** S3 está registrado como dependencia `workspace:*` y tiene typecheck/tests; registrar los otros packages cuando se implementen.
5. **Parcial:** el uso runtime de `generateURL` está decidido e implementado (opt-in explícito, `302`/`308` en el proxy, sin evadir access porque el proxy valida `read` antes de redirigir). Falta verificarlo con adapters externos reales.
6. **Parcial:** S3 está implementado y probado con SDK real contra un endpoint S3 simulado. Siguen pendientes los otros providers; sus SDK tests usarán mocks y las integraciones reales serán opt-in por credenciales de entorno.

## Prioridad sugerida

1. `@flexicms/storage-s3` (base para AWS y S3-compatible como R2 en Node).
2. `@flexicms/storage-vercel-blob` y `@flexicms/storage-gcs`.
3. `@flexicms/storage-azure`.
4. `@flexicms/storage-r2` (runtime Workers específico) y `@flexicms/storage-uploadthing`.

El orden no implica que cada package tenga que bloquear el release del core; el adapter local permite usar uploads sin instalar ninguno.

## Riesgos

- Diferentes SDK tienen APIs de streaming, URL pública y borrado distintas; no filtrarlas al contrato común.
- Presigned URLs o URLs directas pueden evadir Access Control si se convierten en el `url` público por defecto.
- Paquetes consumiendo TS fuente necesitan funcionar con el resolver Astro/Vite; mantener scripts `typecheck` aislados.
- R2 tiene dos modos distintos: endpoint S3 desde Node vs binding de Workers; documentarlos y testearlos como adapters separados.
