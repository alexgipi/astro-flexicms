# Plan Upload Field — FlexiCMS

Análisis de la implementación actual frente al contrato (`spec.md`) y enfoque para completar las brechas.

- **Última actualización:** 2026-09-18
- **Estado:** el tipo `upload` existe como referencia a ID sin colección upload real. Storage y subida de archivos están pendientes.
- **Prerrequisito:** infraestructura común + capa de archivos (**bloqueante**).

## Estado actual (implementado)

- `upload` en `FieldType` (`src/lib/flexi/types.ts`), mapeado a `TEXT` (Postgres) / `string` (Mongo).
- No hay colección `upload` ni endpoints de subida; `upload` es actualmente un placeholder de ID.

## Brechas frente al contrato

| # | Brecha | Requisito | Impacto |
| --- | --- | --- | --- |
| G1 | Sin colección upload real ni storage | R1/R2/R4 | No hay archivos que referenciar |
| G2 | Sin `filterOptions` | R2 | Picker sin restricciones |
| G3 | Sin picker de archivo en el Admin | R4 | UX |

## Enfoque de implementación

- **G1**: bloqueado por la spec de colección upload y la infraestructura de archivos (common R8). Documentar hitos: modelo de documento del archivo (`filename`, `mimeType`, `filesize`, `url`), endpoint de subida, storage adapter.
- **G2/G3**: igual que `relationship` (`filterOptions` + picker), reusando su implementación.

## Orden sugerido

1. Renombrado + tipos (G1).
2. `UploadField` como alias estricto de `relationship` simple con `relationTo` a upload (forma parte de la spec de colección upload).
3. Picker/filterOptions cuando exista la colección upload.

## Riesgos

- Enviar a la BD IDs sin archivo existente: validar existencia solo cuando exista storage.
- No duplicar lógica con `relationship` (mismo motor de populate).