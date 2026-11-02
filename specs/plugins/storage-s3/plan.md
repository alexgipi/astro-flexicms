# Plan Plugin Storage S3 — FlexiCMS

- **Última actualización:** 2026-09-30
- **Estado:** pendiente; el core de plugins está implementado, pero `@flexicms/storage-s3` aún solo exporta el adapter directo.
- **Referencia:** `spec.md`; contrato adapter en `../../upload/storage-adapters/`.
- **Depende de:** `../spec.md` (sistema de plugins).

## Estado actual

- `packages/storage-s3/src/index.ts` exporta `s3StorageAdapter(options)` y crea un `S3Client` por instancia.
- El adapter implementa `put/get/delete` y `generateURL` opt-in; su contrato se prueba en `test/plugins/storage-s3.int.spec.ts`.
- FlexiCMS selecciona el adapter directamente en `collection.upload.adapter`.
- `defineConfig` acepta plugins mediante `FlexiCmsConfigInput`; aún no existe el wrapper `s3Storage`.

## Brechas

1. No hay factory de conveniencia para seleccionar varias colecciones por slug.
2. No hay reglas de transformación para conservar upload config preexistente ni para rechazar conflicto con storage distinto.
3. El adapter existe, por lo que no hay que duplicar ni reescribir su cliente o operaciones.

## Enfoque

1. Implementar `s3Storage(options)` en el paquete existente, sujeto al contrato `FlexiCmsPlugin`.
2. Crear el adapter una vez por factory habilitada y asignarlo únicamente a colecciones seleccionadas.
3. Hacer fail-fast ante colección inexistente o adapter ya configurado; preservar todo lo demás.
4. Probar selección y composición con tests unitarios de config, manteniendo la suite de S3 como verificación del adapter.
5. Documentar API directa y API plugin por separado.

## Riesgos

- Sobrescribir `upload.adapter` podría ocultar objetos en el storage previo: fallar explícitamente, no reemplazar.
- Reusar el adapter implica que las colecciones de una factory comparten bucket/config; documentarlo y usar otra factory para otro bucket.
- Un `publicURL` no debe equivaler a desactivar access control; mantener exactamente los guards del core.
