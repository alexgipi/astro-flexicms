# Tasks Storage Adapters — FlexiCMS

Checklist para `storage-adapters/spec.md`. El core y adapter local se rastrean en `../tasks.md`.

- **Última actualización:** 2026-09-25
- **Estado:** parcial: contrato público `UploadStorageAdapter` y adapter local del core implementados. Paquetes externos, pruebas de conformidad y soporte runtime de `generateURL` pendientes.

## Fase 1 — Contrato

- [x] Definir/exportar `UploadStorageAdapter` y sus tipos públicos en core.
- [ ] Añadir soporte de fuentes `ReadableStream` para `put`; el input actual es `UploadFileInput` con `Uint8Array`. `get` ya devuelve `ReadableStream`; queda validar cobertura de metadata del proveedor, variantes y errores. `generateURL` no está conectado al runtime.
- [x] Integrar adapter local como default sin depender de los packages externos.
- [ ] Añadir tests de conformidad específicos del contrato adapter fake/local.

## Fase 2 — Monorepo y S3

- [ ] Crear `packages/storage-s3` como `@flexicms/storage-s3` con factory y options de AWS SDK v3.
- [ ] Implementar `put/get/delete`, bucket/region/endpoint/credentials y soporte de S3-compatible.
- [ ] Comprobar R2 vía S3 API con test de endpoint/config; no exigir credenciales en CI.
- [ ] Añadir dependencia `workspace:*`, exports TS source, `typecheck` y tests mocked.

## Fase 3 — Providers restantes

- [ ] `@flexicms/storage-vercel-blob` (`@vercel/blob`).
- [ ] `@flexicms/storage-gcs` (`@google-cloud/storage`).
- [ ] `@flexicms/storage-azure` (`@azure/storage-blob`).
- [ ] `@flexicms/storage-r2` (Cloudflare R2 Workers binding).
- [ ] `@flexicms/storage-uploadthing` (Uploadthing).

Cada package obtiene sus credentials de options/entorno del consumidor; no guardar secretos en config serializada al Admin.

## Fase 4 — Integración y verificación

- [ ] Probar `put/get/delete` con adapters externos y route proxy; demostrar que access denegado no llama `get`.
- [ ] Probar errores de proveedor, ausencia de objeto, delete idempotente y URL directa solo por opt-in.
- [ ] Al crear packages, ejecutar typecheck por package, typecheck raíz, tests afectados y build.
- [ ] Documentar integración por proveedor en docs FlexiCMS después de que el API core se estabilice.
