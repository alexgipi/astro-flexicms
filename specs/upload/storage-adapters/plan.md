# Plan Storage Adapters — FlexiCMS

Plan de implementación de `spec.md`, separado del pipeline core de uploads.

- **Última actualización:** 2026-09-27
- **Estado:** contrato `UploadStorageAdapter` y storage local están implementados en el core, con una suite de conformidad reutilizable (`scripts/lib/upload-conformance.ts`) que se ejecuta contra storage local y un adapter externo en memoria, y con `generateURL` consumido en runtime bajo opt-in explícito (`pnpm test:uploads:public-url`). No hay adapters cloud en `packages/`; su implementación y verificación siguen pendientes.

## Estado actual

- El monorepo pnpm ya incluye `packages/*` y hay paquetes workspace de email que sirven de referencia.
- El core declara y exporta `UploadStorageAdapter` en `src/lib/flexi/types.ts`; `put/get/delete` ya forman parte del contrato. `generateURL?` (`string | Promise<string>`) se consume en runtime solo con `disableAccessControl: true`, tanto en el original como en variantes; el proxy redirige con `302`/`308` tras validar el access `read`.
- El adapter local y el ciclo básico de objetos viven en core como default; no crear un package artificial para el filesystem.
- La implementación actual usa `Uint8Array` como input de archivo; el soporte end-to-end de streams que describe la spec no está completado.
- No hay paquetes `@flexicms/storage-*` en `packages/`; el workspace sí contiene paquetes de email que pueden servir de referencia.

## Enfoque

1. **Completado parcialmente:** contrato público `UploadStorageAdapter` y operaciones `put/get/delete` existen; queda concretar compatibilidad de streams/metadata. La validación del contrato ya no está pendiente: `runUploadConformance` (`scripts/lib/upload-conformance.ts`, ejecutada en `pnpm test:uploads:conformance`) es el punto de entrada para cualquier package nuevo.
2. **Completado:** storage local implementado en core como default, verificado con la misma suite de conformidad.
3. **Pendiente:** crear paquetes independientes con factories específicas y tipos de options; los retornos deben ser asignables al tipo del core sin imports runtime.
4. **Pendiente:** registrar cada package con `workspace:*` en la app y ejecutar sus typechecks/tests según el patrón de `specs/email/`.
5. **Parcial:** el uso runtime de `generateURL` está decidido e implementado (opt-in explícito, `302`/`308` en el proxy, sin evadir access porque el proxy valida `read` antes de redirigir). Falta verificarlo con adapters externos reales.
6. **Pendiente:** implementar providers por prioridad, usando SDK mocks en tests y variables de entorno para integración real.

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
