# Tasks Upload Field — FlexiCMS

Checklist de ejecución. Ver `plan.md` para el enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-09-18
- **Estado:** tipo `upload` implementado como referencia de ID; colección upload, renombrado histórico y storage pendientes (storage es **bloqueante** para la parte de archivos).

## Fase 1 — Renombrado (con common Fase 0)

- [x] `image → upload` en `types.ts`, `casting.ts`, `postgres.ts`, `mongo.ts`, `Dashboard.svelte`, `flexicms.config.ts`

## Fase 2 — Tipos y config

- [ ] `UploadField` en la unión (common Fase 1)
- [ ] `validateConfig`: `relationTo` requerido

## Fase 3 — Colección upload (bloqueante externo)

- [ ] Spec de colección `upload` (documento del archivo, endpoints de subida, storage adapter)
- [ ] `validateConfig`: `relationTo` → colección con `upload: true`
- [ ] `filterOptions` y picker de archivo (junto a `relationship`)

## Fase 4 — Verificación

- [ ] `GET /api/posts` devuelve `heroImage` como string (ID)
- [ ] Populate del archivo por `depth` cuando exista la colección
- [ ] Subida y referencia end-to-end cuando exista storage