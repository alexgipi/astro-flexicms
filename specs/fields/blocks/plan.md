# Plan Blocks Field — FlexiCMS

Análisis de la implementación actual frente al contrato (`spec.md`) y enfoque para completar las brechas.

- **Última actualización:** 2026-09-18
- **Estado:** tipo no implementado. **Campo prioritario** (decisión usuario 2026-09-18).
- **Prerrequisitos:** infraestructura común (`common/` Fases 1–3: unión, sanitize, UI de campos) y `../array/` (patrón de filas reordenables listo para reutilizar).

## Estado actual (implementado)

- No existe `blocks` ni `Block`. No hay renderizador anidado de campos todavía.
- `array` tampoco existe — `blocks` comparte con él la base de "array de filas reordenables", por lo que se implementan juntos o en ese orden.

## Brechas frente al contrato

| # | Brecha | Requisito | Impacto |
| --- | --- | --- | --- |
| G1 | No existe `Block`/`BlocksField` en la unión | R1 | Tipado/core |
| G2 | Sin renderizador anidado de campos (los `fields` del bloque son recursivos) | R1.3/R5 | Bloquea UI y validación anidada |
| G3 | Sin persistencia JSONB/array | R5 | BD |
| G4 | Sin validación (min/max rows, blockType, anidada, filterOptions) | R4 | Datos inválidos |
| G5 | Sin editor de bloques en el Admin (drawer, collapsibles, sort, blockName) | R5 | UX |
| G6 | `blockReferences` y `filterOptions` sin soporte en config | R2 | Funcionalidad |
| G7 | Sin integración con `richText` (embebido) | R1 (rich-text) | Feature combo |

## Enfoque de implementación

**Orden (aprobado por usuario: blocks primero, luego rich-text integra bloques):**

1. **Tipos + config** — `Block`, `BlocksField`, reglas de `validateConfig` (slug único entre blocks, `minRows <= maxRows`, `blockReferences` XOR `blocks` salvo vacío permitido).
2. **Persistencia** — columna `JSONB` (postgres) / array (mongo); casting que normaliza ítems con `blockType` y valida shape. Reutilizar el patrón del motor de `array`.
3. **Renderizador anidado de campos** — `FieldWrapper` recursivo (dependencia clave: common Fase 3). Es la pieza que habilita `array`, `group`, `tabs`, `row`, `collapsible`, `ui` y `blocks`.
4. **Redacción de bloques (UI)** — lista de bloques; drawer "Add block" agrupado por `admin.group`; collapsible por bloque con `blockName` y label; drag sort (`admin.isSortable`); quitar/duplicar (duplicar in-place).
5. **Validación** — required, rango de filas, `blockType` permitido, validación de cada campo anidado, reevaluación de `filterOptions` (que produce error al guardar si un bloque ya no aplica).
6. **blockReferences** — resolución global de bloques definidos una vez (documentar implicaciones: acceso evaluado una vez, config idéntica en todos los usos).
7. **richText** — una vez estable, los bloques se embeben en el editor (nodo `block`, ver `../rich-text/`).

## Orden sugerido

1. array/patrón de filas (o blocks directamente con su propio motor de filas reutilizable).
2. Tipos + config + persistencia (G1, G3).
3. FieldWrapper recursivo + validación anidada (G2, G4).
4. Editor de bloques (G5).
5. blockReferences + filterOptions (G6).
6. richText (G7).

## Riesgos

- **Dependencia del renderizador anidado**: sin `FieldWrapper` recursivo no hay UI ni validación anidada; es el cuello de botella.
- **Validación anidada**: los `fields` de un bloque requieren el mismo pipeline (cast + validate) que los top-level; no duplicar lógica.
- **JSONB vs. normalización**: la desviación a JSONB simplifica, pero se pierde el `dbName`/queries por bloque (aceptado; documentar en spec).
- **blockReferences**: no permitir modificar/extender el bloque en la colección que lo referencia (fail fast en config).
- **Render grande**: un documento con 100 bloques degrada el form; apoyarse en collapsibles (`initCollapsed`) y virtualización simple si hace falta.

## Indicadores de éxito

- Crear una página con un mix de bloques, reordenar, duplicar y persistir sin tocar BD manualmente.
- `GET /api/posts` devuelve `layout` con `blockType` por ítem.
- Error claro al guardar con min/max rows violados o blockType no permitido.