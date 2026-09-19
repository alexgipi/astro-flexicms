# Plan Upload Field — FlexiCMS

Análisis de la implementación actual frente al contrato (`spec.md`) y enfoque para completar las brechas.

- **Última actualización:** 2026-09-18
- **Estado:** el tipo existe como `image` (solo referencia a ID sin colección upload real). Renombrado y storage pendientes.
- **Prerrequisito:** infraestructura común + capa de archivos (**bloqueante**).

## Estado actual (implementado)

- `image` en `FieldType` (`src/lib/flexi/types.ts`), mapeado a `TEXT` (postgres) / `string` (mongo).
- No hay colección `upload` ni endpoints de subida; `image` es un placeholder de ID.

## Brechas frente al contrato

| # | Brecha | Requisito | Impacto |
| --- | --- | --- | --- |
| G1 | Tipo llamado `image`, no `upload` | R1 | Renombrado |
| G2 | Sin colección upload real ni storage | R2/R4 | No hay archivos que referenciar |
| G3 | Sin `filterOptions` | R2 | Picker sin restricciones |
| G4 | Sin picker de archivo en el Admin | R4 | UX |

## Enfoque de implementación

- **G1**: renombrado mecánico (common Fase 0); mapping BD/casting idéntico a `relationship` simple.
- **G2**: bloqueado por la spec de colección upload y la infraestructura de archivos (common R8). Documentar hitos: modelo de documento del archivo (`filename`, `mimeType`, `filesize`, `url`), endpoint de subida, storage adapter.
- **G3/G4**: igual que `relationship` (`filterOptions` + picker), reusando su implementación.

## Orden sugerido

1. Renombrado + tipos (G1).
2. `UploadField` como alias estricto de `relationship` simple con `relationTo` a upload (forma parte de la spec de colección upload).
3. Picker/filterOptions cuando exista la colección upload.

## Riesgos

- Enviar a la BD IDs sin archivo existente: validar existencia solo cuando exista storage.
- No duplicar lógica con `relationship` (mismo motor de populate).