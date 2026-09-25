# Tasks Upload Field — FlexiCMS

Checklist del field referencial. La subida del binario está en `../../upload/tasks.md`.

- **Última actualización:** 2026-09-24
- **Estado:** placeholder de tipo implementado; referencia/picker pendientes.

## Fase 1 — Tipo y validación

- [x] Discriminante `upload` y mapping escalar placeholder (`image → upload`).
- [ ] Añadir `relationTo`, `hasMany`, `minRows`, `maxRows`, `maxDepth`, `filterOptions`, `displayPreview` y `admin.isSortable` al tipo.
- [ ] Actualizar config serialization/sanitize/client field.
- [ ] Validar que cada destino exista y tenga `upload` habilitado.

## Fase 2 — Persistencia y populate

- [ ] Validar formas single, polymorphic, hasMany y min/max.
- [ ] Ajustar casting/DB cuando se activen formas polimórficas/multi; preservar IDs string en single.
- [ ] Resolver populate por depth con access `read` del documento destino.
- [ ] Alinear `filterOptions` entre validation server-side y endpoint/picker.

## Fase 3 — Admin

- [ ] Implementar picker para single y multi, incluyendo destinos polimórficos.
- [ ] Renderizar preview vía URL protegida y `displayPreview`.
- [ ] Aplicar `filterOptions`, `minRows`/`maxRows` y sorting.

## Fase 4 — Verificación

- [ ] Tests `validateConfig` de target no existente/no-upload.
- [ ] Tests payload/API single, polymorphic, hasMany y populate con read denied.
- [ ] Test de picker + `filterOptions`/preview.
- [ ] Test end-to-end con archivo creado primero por Local API y referenciado después.
