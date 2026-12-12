# Plan Fields (Common) — FlexiCMS

Análisis de la implementación actual frente al contrato (`spec.md`) y enfoque para completar las brechas.

- **Última actualización:** 2026-11-08
- **Estado:** Fases 0–7 de infraestructura común implementadas; labels de campo localizables para el Admin; `admin.position` main/sidebar implementado y verificado (`../../admin-panel/field-sidebar/`, `test/astro/ssr/admin-field-sidebar-test.spec.ts`). Pendientes: layout `width`, `localized` de valores de contenido, `virtual`, `admin.components.*` y `condition`/`validate` anidados.

## Estado actual (implementado)

- `Field` es una unión discriminada con tipos comunes, escalares y contenedores anidados.
- `sanitizeFields`, `toClientField` y la serialización/rehidratación de funciones están implementados.
- `Field.label` admite strings o mapas por idioma; `toClientField` conserva la forma serializable y los componentes Admin la resuelven reactivamente con el idioma/fallback de `admin.i18n` (`packages/core/src/flexi/labels.ts`, `packages/astro/src/components/admin/FieldWrapper.svelte`).
- `FieldRenderer` y `FieldWrapper` renderizan campos planos y anidados en el Admin.
- `condition`, `validate`, `defaultValue` y el enforcement server-side de `access` están implementados.
- `array`, `group` y `blocks` reutilizan el renderizador recursivo.
- Contenedores de layout `row`, `collapsible` y `tabs` renderizados; `ui` como nodo de presentación sin datos.
- `slug` nativo completo: autogeneración server-side, flag oculto, `useAsSlug`/`checkboxName`/`disableUnique` y UI con botón Regenerar.
- Hooks de campo (`beforeValidate`/`beforeChange`/`afterChange`/`afterRead`) ejecutados desde la capa de operaciones, con recorrido recursivo de contenedores y exclusión por field access en `afterRead`.
- Field access **recursivo** en `group`/`array`/`blocks`/layouts, con decisión por fila, y reflejo en los formularios del Admin (flags por nivel) y en el listado (filas + columnas).
- `admin.position` main/sidebar está implementado para campos raíz de `DocForm`; siguen pendientes `width` y estilos de fila.

## Estado frente al contrato

Las brechas de las Fases 0–7 están resueltas para campos planos, anidados y de layout: `access` tiene enforcement server-side y reflejo en el Admin, y los hooks se ejecutan en la capa de operaciones. Otros tipos compuestos continúan en sus specs específicas.

## Estudio complementario (2026-09-18)

- Se leyeron los 24 docs de `docs/fields/` y se crearon 22 carpetas de spec per-field (mapa en `spec.md` R10), siguiendo el formato de `text/` (spec/plan/tasks).
- El estado por campo (✅/⚠️/❌) está en cada plan.md per-field y en la tabla R10.
- **Prioridad acordada con el usuario:** `blocks` se implementa primero (roadmap propio con `richText` integrando bloques); los campos presentacionales (`group`/`tabs`/`row`/`collapsible`/`ui`) dependen de la Fase UI y son de bajo riesgo.
- **Custom components confirmado fuera de scope**; cada spec lo refleja como dependencia no bloqueante. `typescriptSchema` (R9) quedó cerrado el 2026-12-12 por `../../typescript/generating-types/`.

## Trabajo pendiente

1. ~~Exponer la operación `duplicate` en la Local API para que `beforeDuplicate` sea alcanzable.~~ **Resuelto** (local-api L14.3/Fase 11).
2. Opciones visuales de layout pendientes: `width` y estilos de fila. `admin.position` main/sidebar está implementado en `../../admin-panel/field-sidebar/`.
3. Completar `relationship`, `upload` y los pendientes de `richText` (validación, MongoDB, `editor.features`, `blocks`) según sus roadmaps.

## Orden sugerido

1. Renombrado (G1).
2. Tipos (G2).
3. Sanitize + serialización (G3/G4).
4. UI: edit view + FieldWrapper + TextField + store (G5/G6) — habilita condition y opciones admin.
5. Validate server (G7 parcial).
6. Hooks/access (G7) — con capa de operaciones + auth. **✅ hecho**: hooks ejecutados desde `operations.ts`; field access recursivo y su reflejo en el Admin.

## Riesgos

- El renombrado toca ejemplos de otras specs y `flexicms.config.ts`; verificar con una migración o push en dev que las tablas siguen siendo compatibles.
- `toClientField` es la frontera de seguridad: nunca enviar `hooks`/`access` ni funciones sin serializar al Admin.
- El cambio de `CollectionField` a unión afecta a `populate.ts`, `select.ts`, `nested-where.ts`, `collections.ts` y las rutas API; mantener la proyección de columnas intacta.
