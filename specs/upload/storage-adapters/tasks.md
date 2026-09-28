# Tasks Storage Adapters — FlexiCMS

Checklist para `storage-adapters/spec.md`. El core y adapter local se rastrean en `../tasks.md`.

- **Última actualización:** 2026-09-27
- **Estado:** parcial: contrato público `UploadStorageAdapter` y adapter local del core implementados, con suite de conformidad reutilizable en el core y con `generateURL` ya consumido en runtime bajo opt-in explícito. Paquetes externos pendientes.

## Fase 1 — Contrato

- [x] Definir/exportar `UploadStorageAdapter` y sus tipos públicos en core.
- [ ] Añadir soporte de fuentes `ReadableStream` para `put`; el input actual es `UploadFileInput` con `Uint8Array`. `get` ya devuelve `ReadableStream`; queda validar cobertura de metadata del proveedor, variantes y errores. `generateURL` sí está conectado al runtime (A3.3), con `string | Promise<string>` y cache por clave.
- [x] Integrar adapter local como default sin depender de los packages externos.
- [x] Añadir tests de conformidad del contrato adapter: suite reutilizable `runUploadConformance` en `scripts/lib/upload-conformance.ts`, ejecutada en `pnpm test:uploads:conformance` contra el storage local y un adapter externo en memoria (52/52). Cubre store/read/serving, bytes y `contentType`, `storageKey` no expuesto, prefijos, replace con limpieza, `removeUploadFile`, borrado en cascada, idempotencia ante objetos ausentes, guarda de adapter ajeno y contrato de `generateURL` incluido su consumo en runtime solo con opt-in. Cada package externo debe ejecutarla con su propia suite de mocks (Fase 4).
- [x] Verificar el consumo de `generateURL` en runtime con opt-in explícito (`pnpm test:uploads:public-url`): `string` y `Promise<string>`, original y variantes, `302`/`308` en el proxy, `403` previo con `read` denegado y fallback a la ruta proxy.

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

- [ ] Probar `put/get/delete` con adapters externos y route proxy; demostrar que access denegado no llama `get`. La suite `runUploadConformance` ya cubre el ciclo completo vía runtime para cualquier adapter, incluidos los guards de `storageAdapter`.
- [ ] Probar errores de proveedor; la ausencia de objeto, el delete idempotente y la URL directa solo por opt-in ya están cubiertos en el core (`pnpm test:uploads:conformance` y `pnpm test:uploads:public-url`).
- [ ] Al crear packages, ejecutar typecheck por package, typecheck raíz, tests afectados y build.
- [ ] Documentar integración por proveedor en docs FlexiCMS después de que el API core se estabilice.
