# Tasks Plugin Storage S3 — FlexiCMS

- **Estado:** pendiente; el core de plugins está implementado, pero `@flexicms/storage-s3` aún solo exporta el adapter directo.

## Fase 1 — API

- [ ] Definir/exportar `S3StoragePluginOptions` y `s3Storage` desde `packages/storage-s3/` (reexportados en `src/index.ts`).
- [ ] Tipar el retorno con `FlexiCmsPlugin` (import solo de tipos, sin dependencia runtime de la app/core).
- [ ] Reusar `s3StorageAdapter` sin cambiar el contrato ni duplicar cliente/operaciones.
- [ ] Documentar en JSDoc selección por slug, `enabled`, errores y ausencia de opciones por colección.

## Fase 2 — Transformación

- [ ] No-op sin crear adapter/S3Client cuando `enabled: false` o ningún slug es `true`.
- [ ] Validar `collections` (obligatorio), slugs activos existentes, colecciones con `upload` habilitado y ausencia de `upload.adapter` preexistente.
- [ ] Crear un adapter compartido por factory y transformar solo colecciones seleccionadas en copias inmutables.
- [ ] Convertir `upload: true` en `{ adapter }` y hacer spread de `upload` objeto preservando todas sus opciones; preservar fields/access/resto de la colección.
- [ ] Errores con slug afectado y sin secretos (`config.credentials`, etc.).

## Fase 3 — Verificación y documentación

- [ ] Tests unitarios del plugin: selección parcial, `false`/no listadas, `enabled: false`, selección vacía, `collections` inválido, slug inexistente, colección sin `upload`, `upload: true`, preservación de opciones, conflicto (incluido `name: 's3'`), inmutabilidad, adapter compartido, factories separadas, composición con otro plugin, errores sin secretos y `validateConfig`.
- [ ] Incluir los tests del plugin en `pnpm test:storage-s3` sin regresar `test/plugins/storage-s3.int.spec.ts`.
- [ ] Documentar adapter directo, plugin, selección, errores y límites de `publicURL`/`disableAccessControl` en `packages/storage-s3/README.md`.
- [ ] Ejecutar `pnpm --filter @flexicms/storage-s3 typecheck`, `pnpm typecheck`, `pnpm test:storage-s3`, `pnpm test:uploads`, `pnpm test:plugins` y `pnpm build`.
- [ ] Actualizar DoD de `spec.md`, estado de `plan.md`/`tasks.md` y tabla de `specs/README.md`.
