# Plan Group Field — FlexiCMS

Análisis de la implementación actual frente al contrato (`spec.md`) y enfoque para completar las brechas.

- **Última actualización:** 2026-11-17
- **Estado:** implementado y verificado (groups estructurales y presentacionales, persistencia, paths/validación, UI, access y hooks).

## Estado actual (implementado)

- `GroupFieldType` con `name` opcional y validación de config (`fields` requerido, recursión de nested fields; label opcional para grupos presentacionales).
- Persistencia JSONB (postgres) / objeto (mongo); casting recursivo `castGroup` (filtra `_key` y props extra) y `emptyValue('group') = {}`.
- Con `name`, persiste como objeto y valida por path (`address.city`); sin `name`, los fields son transparentes a los datos y paths, también dentro de un grupo estructural.
- UI: `FieldRenderer` conserva el wrapper/clases y `GroupEditor.svelte` soporta ambos modos, propagando paths absolutos. Field access y hooks recorren los hijos presentacionales en el contenedor correcto.

## Brechas frente al contrato

| # | Brecha | Requisito | Impacto |
| --- | --- | --- | --- |
| — | Sin brechas conocidas para ambos modos; evidencia en Fase 5 de `tasks.md` y tests de fields/hooks. | — | — |

## Enfoque de implementación

- Expandir grupos sin `name` como contenedores transparentes en esquema, casting, validación, consultas, access y hooks; conservar grupos nombrados como objetos.
- Reutilizar `GroupEditor.svelte` y actualizar objetos estructurales con paths completos para que un grupo visual anidado edite a sus hermanos.

## Orden sugerido

1. Fase UI del common (renderizador recursivo).
2. Tipos + persistencia + paths (con common Fase 1 y adaptadores).
3. Render del grupo.

## Riesgos

- Los `paths` compuestos (`address.city`) deben funcionar en `casting`, `validate`, `access` (ya jerárquico) y en los errores de validación (mensaje con path completo).
