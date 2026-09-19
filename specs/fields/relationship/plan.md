# Plan Relationship Field — FlexiCMS

Análisis de la implementación actual frente al contrato (`spec.md`) y enfoque para completar las brechas.

- **Última actualización:** 2026-09-18
- **Estado:** el tipo existe como `relationship` (renombrado completado en common Fase 0) con `relationTo`/`hasMany`/`maxDepth` ya tipados; falta polimórfica explícita, `filterOptions`/`sortOptions` y UI.
- **Prerrequisito:** infraestructura común (`specs/fields/common/*`) y motor de queries (`specs/queries/depth/`).

## Estado actual (implementado)

- `relationship` en `FieldType` (`src/lib/flexi/types.ts`) con `relationTo: string`, `hasMany`, `maxDepth` (validados en `validateConfig`: `relationTo` requerido, `maxDepth >= 0`).
- Persistencia: postgres `TEXT` para simple, `TEXT[]` para `hasMany` simple; polimórfica → `JSONB` (cuando exista); mongo valor directo (`src/lib/db/*`).
- Populate: `populate.ts` filtra `type === 'relationship'` → resolver por `depth` (ver `specs/queries/depth/`).
- Casting: `castValue('relationship', v)` fuerza string / string[] según `hasMany`.
- `populate`/`nested-where`/`collections.ts` usan `type === 'relationship'`.

## Brechas frente al contrato

| # | Brecha | Requisito | Impacto |
| --- | --- | --- | --- |
| G1 | ~~Tipo llamado `relation`, no `relationship`~~ ✅ renombrado (common Fase 0) | R1 | Resuelto |
| G2 | `relationTo` solo string (sin polimórfica array) | R1.1 | Tipado + payload `{ relationTo, value }` |
| G3 | Sin `filterOptions`/`sortOptions` | R2 | Picker sin restricciones |
| G4 | Sin UI de picker (búsqueda, multi, isSortable) | R2/R4 | UX |
| G5 | Sin validación del payload polimórfico | R3 | Datos inválidos |

## Enfoque de implementación

- **G2**: `relationTo: string | string[]`; casting/payload `{ relationTo, value }` cuando polimórfica.
- **G3**: `filterOptions`/`sortOptions` evaluadas en la capa de queries/render del picker (server serializa la Where).
- **G4**: `RelationshipField.svelte` con búsqueda y multi (comparte patrón multi-valor con `select.hasMany`).
- **G5**: validación del payload en `validate` (server) y en el form (cliente).

## Orden sugerido

1. ✅ Renombrado (common Fase 0) — completado.
2. Polimórfica en tipos/casting (G2) con helper de payload-shape.
3. Validaciones (G5).
4. UI del picker (G4) — depende de la Fase UI de common.

## Riesgos

- El populate existente asume `relationTo` simple; la polimórfica cambia la forma del valor y debe ajustar `populate.ts` y `nested-where.ts`.
- `hasMany` + polimórfica (array de `{relationTo, value}`) es la combinación más delicada del casting.