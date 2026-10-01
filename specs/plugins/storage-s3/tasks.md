# Tasks Plugin Storage S3 — FlexiCMS

- **Estado:** pendiente; el core de plugins está implementado, pero `@flexicms/storage-s3` aún solo exporta el adapter directo.

## Fase 1 — API

- [ ] Definir/exportar `S3StoragePluginOptions` y `s3Storage` desde el package existente.
- [ ] Reusar la implementación `s3StorageAdapter`, sin cambiar el contrato ni duplicar el cliente.
- [ ] Definir selección por slug, `enabled` y reglas de error en docs/JSDoc.

## Fase 2 — Transformación

- [ ] Transformar únicamente colecciones seleccionadas.
- [ ] Preservar `upload` y colección; crear `upload` si no existe.
- [ ] Rechazar slugs inexistentes y adapters preexistentes distintos.
- [ ] Evitar inicializar S3 cuando el plugin está deshabilitado.

## Fase 3 — Verificación

- [ ] Tests de selección, disabled, conflictos, preservación y composición.
- [ ] Ejecutar `pnpm --filter @flexicms/storage-s3 typecheck`, `pnpm typecheck` y `pnpm test:storage-s3`.
- [ ] Ejecutar `pnpm test:uploads` y `pnpm build`.
- [ ] Documentar ambos estilos de configuración en `packages/storage-s3/README.md`.
