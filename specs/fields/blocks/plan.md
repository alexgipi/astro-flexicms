# Plan Blocks Field — FlexiCMS

Análisis de la implementación actual frente al contrato (`spec.md`) y enfoque para completar las brechas.

- **Última actualización:** 2026-12-20
- **Estado:** Núcleo implementado y verificado (Fases 1–5 y 7, incluida persistencia de arrays vacíos) y Fase 6 resuelta desde `../rich-text/` (G6: nodo `block` embebido, 2026-12-16). Pendiente: validación manual de la UI.
- **Prioridad:** campo prioritario (decisión usuario 2026-09-18).
- **Prerrequisitos satisfechos:** infraestructura común (`common/` Fases 1–3) y `../array/` (motor de filas reutilizado).

## Estado actual

Está implementado el núcleo de `blocks`:

- `Block` y `BlocksField` están tipados y validados.
- Cada bloque lleva un `id` UUID persistido, estable en edición/reordenación y regenerado al duplicar/pegar (mismo contrato en `flexiBlock` de `richText`).
- Persistencia y casting funcionan con JSONB en PostgreSQL y arrays en Mongo.
- `FieldRenderer` permite renderizar campos anidados por path.
- `BlockEditor` soporta añadir, quitar, duplicar, colapsar y reordenar bloques.
- `blockReferences` y `filterOptions` están implementados, incluida la validación server-side.
- `array` aporta el motor de filas reutilizado por `blocks`.
- Los campos ausentes/vacíos se mantienen como `[]`; PostgreSQL serializa los arrays JSONB explícitamente, y las lecturas normalizan `{}` legado.

Pendientes actuales:

- Validación manual de la UI en el Admin.
- Drag & drop nativo y búsqueda en el drawer, como mejoras no bloqueantes.
- Integración con `richText` mediante un nodo `block` embebido.

## Brechas frente al contrato

| # | Brecha | Estado | Pendiente |
| --- | --- | --- | --- |
| G1 | `Block`/`BlocksField` en la unión | Resuelta | — |
| G2 | Renderizador anidado de campos | Resuelta | — |
| G3 | Persistencia JSONB/array y casting | Resuelta | — |
| G4 | Validación de filas, `blockType`, campos anidados y `filterOptions` | Resuelta | — |
| G5 | Editor Admin: drawer, collapsibles, sort, `blockName` | Implementada | Validación manual; drag & drop y búsqueda son mejoras opcionales |
| G6 | `blockReferences` y `filterOptions` | Resuelta | — |
| G7 | Integración con `richText` | Resuelta (2026-12-16, desde `../rich-text/` G6/R6) | Nodo `block` embebido y render reutilizado |

## Enfoque de implementación

**Orden (aprobado por usuario: blocks primero, luego rich-text integra bloques):**

1. **Tipos + config** — `Block`, `BlocksField`, reglas de `validateConfig` (slug único entre blocks, `minRows <= maxRows`, `blockReferences` XOR `blocks` salvo vacío permitido).
2. **Persistencia** — columna `JSONB` (postgres) / array (mongo); casting que normaliza ítems con `blockType` y valida shape. Reutilizar el patrón del motor de `array`.
3. **Renderizador anidado de campos** — `FieldWrapper` recursivo (dependencia clave: common Fase 3). Es la pieza que habilita `array`, `group`, `tabs`, `row`, `collapsible`, `ui` y `blocks`.
4. **Redacción de bloques (UI)** — lista de bloques; drawer "Add block" agrupado por `admin.group`; collapsible por bloque con `blockName` y label; drag sort (`admin.isSortable`); quitar/duplicar (duplicar in-place).
5. **Validación** — required, rango de filas, `blockType` permitido, validación de cada campo anidado, reevaluación de `filterOptions` (que produce error al guardar si un bloque ya no aplica).
6. **blockReferences** — resolución global de bloques definidos una vez (documentar implicaciones: acceso evaluado una vez, config idéntica en todos los usos).
7. **richText** — una vez estable, los bloques se embeben en el editor (nodo `block`, ver `../rich-text/`).

## Siguiente orden de trabajo

1. Validar manualmente el editor de bloques en el Admin.
2. ~~Implementar el modelo JSON mínimo de `richText` y su validación.~~ **Modelo hecho** (2026-09-30, formato ProseMirror en `../rich-text/spec.md` R2); su validación sigue pendiente.
3. ~~Añadir persistencia JSONB/Mongo para `richText`.~~ **JSONB hecha** (2026-09-30); Mongo sigue pendiente.
4. Integrar el nodo `block` reutilizando `BlockEditor` y las reglas de `blocks`.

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
