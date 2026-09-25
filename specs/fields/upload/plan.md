# Plan Upload Field — FlexiCMS

Análisis de la implementación actual frente al contrato (`spec.md`).

- **Última actualización:** 2026-09-24
- **Estado:** el discriminante `upload` existe como placeholder escalar; no resuelve referencias ni tiene picker.
- **Prerrequisitos:** primero contrato/core de uploads (`../../upload/spec.md`); Local API ya está implementada y su soporte `file`/`filePath` se integra por `../../local-api/spec.md`.

## Estado actual

- `UploadFieldType` existe en `src/lib/flexi/types.ts`, pero actualmente declara solo `type: 'upload'`; falta tipar `relationTo` y demás opciones.
- `upload` se mapea a `TEXT`/`string` como referencia simple. No hay colecciones habilitadas para uploads ni documentos de archivo.
- No hay populate ni picker específico; se deben reutilizar las reglas y UI de `relationship` donde corresponda.

## Brechas

| # | Brecha | Requisito | Impacto |
| --- | --- | --- | --- |
| G1 | Falta tipo/config de referencia completa | F1/F2 | Config no tipada |
| G2 | Sin `relationTo` contra colecciones upload | F4 | No hay destinos válidos |
| G3 | Sin validación/persistencia polymorphic y hasMany | F1/F4 | No hay formas avanzadas |
| G4 | Sin filtro/picker/preview | F3/F5 | UX y validación |
| G5 | Core uploads aún pendiente | `../../upload/` | No existen documentos de archivo |

## Enfoque

1. Completar `UploadFieldType` y su entrada en el union `ClientField`; alinear `../common/spec.md` con las formas polimórfica y `hasMany`.
2. Esperar la configuración `Collection.upload` del core para validar cada `relationTo`.
3. Reutilizar `relationship`/populate para cargar el documento; añadir reglas de forma upload y `filterOptions`.
4. Implementar el picker después del endpoint/candidatos y del endpoint seguro de serving definidos por la spec core.
5. Probar selección/populate separadamente de create de archivo; Local API `file`/`filePath` pertenece al flujo collection-level.
