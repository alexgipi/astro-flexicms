# Plan Plugin Storage S3 — FlexiCMS

- **Última actualización:** 2026-12-27
- **Estado:** pendiente; el core de plugins está implementado, pero `@flexicms/storage-s3` aún solo exporta el adapter directo.
- **Referencia:** [`spec.md`](spec.md); contrato adapter en [`../../upload/storage-adapters/spec.md`](../../upload/storage-adapters/spec.md) y doc de proveedor en [`../../../docs/upload/storage-adapters.md`](../../../docs/upload/storage-adapters.md).
- **Depende de:** [`../spec.md`](../spec.md) (sistema de plugins).

## Estado actual

- `packages/storage-s3/src/index.ts` exporta `s3StorageAdapter(options)` y crea un `S3Client` por instancia; opciones `bucket`, `config`, `acl`, `publicURL`.
- El adapter implementa `put/get/delete` y `generateURL` opt-in; su contrato se prueba en `test/plugins/storage-s3.int.spec.ts` (`pnpm test:storage-s3`).
- FlexiCMS selecciona el adapter directamente en `collection.upload.adapter`; `upload` admite `true | UploadConfig` y el runtime normaliza `true` a defaults.
- `defineConfig` acepta plugins mediante `FlexiCmsConfigInput` (`FlexiCmsPlugin` en `packages/core/src/flexi/types.ts`) y los ejecuta en orden antes de validar y registrar bloques; aún no existe el wrapper `s3Storage`.

## Decisiones de la spec (revisión 2026-12-27)

1. **Selección** `collections: Record<string, boolean>` explícita; solo `true` transforma. Las opciones por colección (`prefix`, `useCompositePrefixes`, `disableAccessControl`, `imageSizes`, etc.) viven en `collection.upload` y el plugin las preserva, en lugar de duplicarlas.
2. **Colección sin `upload`:** error de configuración con slug. No se habilita `upload` implícitamente porque cambiaría la colección a upload (campos administrados, multipart, widget Admin) como efecto secundario de configurar storage.
3. **Conflicto:** cualquier `upload.adapter` preexistente falla, incluso con `name: 's3'`, porque el runtime solo compara nombres y un cambio de bucket pasaría inadvertido.
4. **Deshabilitado o sin selección `true`:** no-op sin crear adapter/cliente ni validar bucket/credenciales.
5. **Una factory = un adapter/cliente** compartido por sus colecciones; otro bucket/config/`publicURL` usa otra factory.
6. **`publicURL`:** no activa acceso público; sigue requiriendo `upload.disableAccessControl: true` y los guards del core (U6.3/A3.3).

## Brechas

1. No hay factory de conveniencia para aplicar S3 a varias colecciones por slug.
2. No hay reglas implementadas de transformación/inmutabilidad ni de rechazo para colección inexistente, colección no upload o adapter preexistente.
3. No hay manejo de `enabled: false` / selección vacía que evite inicializar S3.
4. El README solo documenta el adapter directo; faltan ejemplos y límites del wrapper.
5. El adapter existe, por lo que no hay que duplicar ni reescribir su cliente u operaciones.

## Enfoque

1. Implementar `s3Storage(options)` y `S3StoragePluginOptions` en `packages/storage-s3/src/` (reexportado desde `index.ts`), tipando el retorno con `FlexiCmsPlugin` (solo tipo, sin dependencia runtime del core).
2. Resolver selección y validaciones antes de crear el adapter: `enabled: false` o sin slugs `true` devuelven la config intacta; luego validar `collections`, existencia de cada slug activo, que tenga `upload` y que no exista `upload.adapter`.
3. Crear un único `s3StorageAdapter` por factory habilitada y asignarlo en copias inmutables de las colecciones seleccionadas (`upload: true` → `{ adapter }`; objeto → `{ ...upload, adapter }`).
4. Añadir tests unitarios de config en la suite central y mantener/ejecutar la suite de conformidad S3 existente en `pnpm test:storage-s3`.
5. Documentar en `packages/storage-s3/README.md` ambos estilos (adapter directo y plugin), selección, errores y límites de `publicURL`.

## Riesgos

- Sobrescribir `upload.adapter` podría ocultar objetos en el storage previo: fallar explícitamente, no reemplazar.
- Reusar el adapter implica que las colecciones de una factory comparten bucket/config; documentarlo y usar otra factory para otro bucket.
- Un `publicURL` no debe equivaler a desactivar access control; mantener exactamente los guards del core.
- Mutar la config o las colecciones recibidas rompería la composición de plugins; construir copias nuevas.
- Los errores de validación del SDK/adapter podrían arrastrar opciones sensibles; no incluir `config`/credentials en mensajes.
