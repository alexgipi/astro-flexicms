# Plan Default Fields — FlexiCMS

Análisis de la implementación actual frente al contrato (`spec.md`) y enfoque para completar las brechas.

- **Última actualización:** 2026-09-18
- **Estado:** parcial (⚠️): `id`/`createdAt`/`updatedAt` ✅; auth parcial vía `resolveAuthFields`; upload/trash/drafts ❌ por features pendientes.

## Estado actual (implementado)

- `id` (UUID string) + `createdAt`/`updatedAt` generados en la creación/escritura de colecciones.
- `resolveAuthFields` (`src/lib/auth/fields`) inyecta campos auth (email/password/…) con merge de overrides (usado por `injectSlugFields`).
- Campos `image`/`date` antiguos se renombran (common Fase 0).

## Brechas frente al contrato

| # | Brecha | Requisito | Impacto |
| --- | --- | --- | --- |
| G1 | Sin `deletedAt`/`trash` | R1 | ✗ feature trash pendiente |
| G2 | Sin `_status`/drafts/versionado | R1 | ✗ feature drafts pendiente |
| G3 | Sin campos upload generados | R3 | depende de colección upload |
| G4 | Custom ID (`number`/`text`) sin soporte | R1.1 | decisión futura |
| G5 | Campos reservados sin rechazo en config | R4/R5 | protección pendiente |

## Enfoque de implementación

- **G1/G2/G3**: bloqueados por sus features (trash/trash soft-delete, drafts/versionado, uploads). Documentar hitos.
- **G4**: decidir cuándo fluya: requiere respetar `id` custom en BD (PK) y queries.
- **G5**: `validateConfig` rechaza campos reservados no soportados (fail fast).

## Orden sugerido

1. G5 (fail fast de reservados) — barato y previene configs rotas.
2. Campos upload con la colección upload.
3. trash/drafts cuando sus features existan.

## Riesgos

- Renombrar tipos de los generados (boolean→checkbox, datetime→date) debe respetar los campos ya persistidos.