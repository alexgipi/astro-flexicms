# Plan Fields (Common) — FlexiCMS

Análisis de la implementación actual frente al contrato (`spec.md`) y enfoque para completar las brechas.

- **Última actualización:** 2026-09-19
- **Estado:** infraestructura común implementada para campos planos y anidados. Pendientes: hooks, layout avanzado, reflejo visual de access en Admin y campos todavía bloqueados por dependencias.

## Estado actual (implementado)

- `Field` es una unión discriminada con tipos comunes, escalares y contenedores anidados.
- `sanitizeFields`, `toClientField` y la serialización/rehidratación de funciones están implementados.
- `FieldRenderer` y `FieldWrapper` renderizan campos planos y anidados en el Admin.
- `condition`, `validate`, `defaultValue` y el enforcement server-side de `access` están implementados.
- `array`, `group` y `blocks` reutilizan el renderizador recursivo.
- Las opciones de layout (`width`, `position`, `style`, `className`), hooks y algunas integraciones de campos siguen pendientes.

## Estado frente al contrato

Las brechas de las Fases 0–6 están resueltas para campos planos y anidados. La Fase 7 queda parcial: `access` tiene enforcement server-side, pero hooks y reflejo visual de permisos en el Admin requieren capas adicionales. Las opciones de layout y algunos tipos compuestos continúan en sus specs específicas.

## Estudio complementario (2026-09-18)

- Se leyeron los 24 docs de `docs/fields/` y se crearon 22 carpetas de spec per-field (mapa en `spec.md` R10), siguiendo el formato de `text/` (spec/plan/tasks).
- El estado por campo (✅/⚠️/❌) está en cada plan.md per-field y en la tabla R10.
- **Prioridad acordada con el usuario:** `blocks` se implementa primero (roadmap propio con `richText` integrando bloques); los campos presentacionales (`group`/`tabs`/`row`/`collapsible`/`ui`) dependen de la Fase UI y son de bajo riesgo.
- **Custom components confirmado fuera de scope** (R9); cada spec lo refleja como dependencia no bloqueante.

## Trabajo pendiente

1. Completar el renderizado de layout con `row`, `tabs`, `collapsible` y `ui`.
2. Implementar hooks en la capa de operaciones.
3. Reflejar `access.read`/`access.update` en la UX del Admin.
4. Completar `relationship`, `upload`, `richText` y los campos dependientes según sus roadmaps.

## Orden sugerido

1. Renombrado (G1).
2. Tipos (G2).
3. Sanitize + serialización (G3/G4).
4. UI: edit view + FieldWrapper + TextField + store (G5/G6) — habilita condition y opciones admin.
5. Validate server (G7 parcial).
6. Hooks/access (G7) — con capa de operaciones + auth.

## Riesgos

- El renombrado toca ejemplos de otras specs y `flexicms.config.ts`; verificar con una migración o push en dev que las tablas siguen siendo compatibles.
- `toClientField` es la frontera de seguridad: nunca enviar `hooks`/`access` ni funciones sin serializar al Admin.
- El cambio de `CollectionField` a unión afecta a `populate.ts`, `select.ts`, `nested-where.ts`, `collections.ts` y las rutas API; mantener la proyección de columnas intacta.