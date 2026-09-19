# Plan Array Field — FlexiCMS

Análisis de la implementación actual frente al contrato (`spec.md`) y enfoque para completar las brechas.

- **Última actualización:** 2026-09-18
- **Estado:** tipo no implementado. Comparte el motor de filas con `blocks` (⭐ priorizado).
- **Prerrequisitos:** infraestructura común (`common/` Fases 1–3) y `../blocks/` (mismo motor de filas).

## Estado actual (implementado)

- No existe `array` en la unión ni en adaptadores. No hay renderizador anidado de campos.

## Brechas frente al contrato

| # | Brecha | Requisito | Impacto |
| --- | --- | --- | --- |
| G1 | No existe `ArrayField` en la unión | R1 | Tipado |
| G2 | Sin renderizador anidado de campos (filas con `fields`) | R1.2 | Bloquea UI y validación |
| G3 | Sin persistencia JSONB/array | R4 | BD |
| G4 | Sin validación (rango, filas anidadas) | R3 | Datos inválidos |
| G5 | Sin editor de filas en el Admin | R2/R4 | UX |

## Enfoque de implementación

- **Compartir el motor con `blocks`**: row renderer, collapsibles, sort y drawer se implementan una vez y se reutilizan. Orden recomendado: `array` primero (más simple), `blocks` después (añade `blockType` y mezcla de esquemas).
- **G2**: `FieldWrapper` recursivo con path por fila (`<name>.<idx>.<campo>`).
- **G3**: JSONB/mongo; casting del array.
- **G5**: filas reordenables + collapsibles + labels.

## Orden sugerido

1. Tipos + config (minRows/maxRows, fields requerido).
2. Persistencia + validación.
3. Editor de filas (compartido con blocks).
4. blocks reutiliza y extiende (blockType, filterOptions, blockReferences).

## Riesgos

- Duplicar el motor de filas entre array y blocks: implementarlo una vez en un componente compartido.
- Claves de fila inestables rompen el foco del input al reordenar.