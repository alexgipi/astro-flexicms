# Tasks Relationship Field — FlexiCMS

Checklist de ejecución. Ver `plan.md` para el enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-09-18
- **Estado:** tipo base (`relation`) implementado; renombrado y ampliaciones pendientes (requiere common Fases 0–5).

## Fase 1 — Renombrado (con common Fase 0)

- [ ] `relation → relationship` en `types.ts`, `config-helpers.ts`, `casting.ts`, `postgres.ts`, `mongo.ts`, `populate.ts`, `nested-where.ts`, `collections.ts`, `Dashboard.svelte`, `flexicms.config.ts`, `specs/queries/depth/spec.md`

## Fase 2 — Polimórfica (R1.1/R1.3)

- [ ] `relationTo: string | string[]` en `RelationshipField`
- [ ] Payload shape: simple `string`; `hasMany` `string[]`; polimórfica `{ relationTo, value }` (y array con `hasMany`)
- [ ] Casting y populate ajustados a la forma polimórfica
- [ ] `validateConfig`: `relationTo` existente en colecciones

## Fase 3 — Validación

- [ ] Valores = ID string válido (single y multi)
- [ ] Polimórfica: `relationTo` ∈ array configurado, en server y cliente

## Fase 4 — filterOptions / sortOptions (R2)

- [ ] Tipado `filterOptions`/`sortOptions` (función → Where serializada)
- [ ] Evaluación server-side en el picker (endpoint de candidatos)

## Fase 5 — UI (requiere common Fase 3)

- [ ] `RelationshipField.svelte`: búsqueda, multi (hasMany), isSortable
- [ ] Populate por depth visible en el Admin (si aplica)

## Fase 6 — Verificación

- [ ] `GET /api/posts` devuelve la relación con la forma correcta (simple/polimórfica/hasMany)
- [ ] `maxDepth` limita el populate
- [ ] Guardar un ID inexistente no rompe (o valida según decisión)