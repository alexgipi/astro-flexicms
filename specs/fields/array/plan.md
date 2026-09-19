# Plan Array Field — FlexiCMS

Análisis de la implementación actual frente al contrato (`spec.md`) y enfoque para completar las brechas.

- **Última actualización:** 2026-09-19
- **Estado:** implementado y verificado (Fases 1–5). Comparte el motor de filas con `blocks`.
- **Prerrequisitos satisfechos:** infraestructura común (`common/` Fases 1–3) y el renderizador recursivo.

## Estado actual

- `ArrayField` está integrado en la unión de campos y en la validación de config.
- La persistencia usa JSONB en PostgreSQL y arrays en Mongo.
- `FieldRenderer` valida y renderiza campos anidados por path.
- `ArrayEditor` soporta añadir, quitar, duplicar, reordenar y colapsar filas.
- El motor de filas se reutiliza en `blocks`.

## Estado frente al contrato

Las brechas G1–G5 están resueltas. La verificación cubre round-trip POST/PATCH, límites de filas y validación anidada; el motor queda disponible para `blocks`.

## Implementación realizada

- Se implementó un motor de filas compartido con `blocks`.
- `FieldWrapper` es recursivo y conserva paths como `<name>.<idx>.<campo>`.
- El casting y la persistencia usan JSONB/Mongo.
- El editor soporta filas reordenables, collapsibles, labels, duplicado y eliminación.

## Siguiente relación

`blocks` reutiliza este motor y añade `blockType`, `filterOptions` y `blockReferences`.

## Riesgos

- Duplicar el motor de filas entre array y blocks: implementarlo una vez en un componente compartido.
- Claves de fila inestables rompen el foco del input al reordenar.