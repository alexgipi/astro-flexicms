# Plan Orderable — Collections y Join

Brechas frente al contrato de `spec.md` y enfoque para implementar la ordenación manual compartida. `specs/README.md` es la fuente de progreso.

- **Última actualización:** 2026-10-20
- **Estado:** ⚠️ Runtime, APIs y Admin implementados; faltan HTTP E2E de la mutation, conformance live PostgreSQL/MongoDB y QA visual/teclado.

## Estado actual

- `Collection.orderable`, `Collection.defaultSort` y `JoinFieldType.orderable` están tipados y validados en `src/lib/flexi/types.ts` y `src/lib/flexi/config-helpers.ts`; los Joins orderable requieren `on` singular y no se aceptan en estructuras ni Globals.
- `src/lib/orderable.ts` expone fractional indexing con alfabeto `0123456789abcdefghijklmnopqrstuvwxyz`, el helper `getJoinOrderFieldName`, la inyección de campos internos, backfill y lifecycle de ranks.
- `src/lib/collections.ts`/`ensureSchema` inyecta `_order` y ranks Join ocultos/indexados; PostgreSQL usa `COLLATE "C"` y MongoDB collation `simple` para mantener el orden lexical.
- `src/lib/local-api/operations.ts` aplica sort default, asigna ranks en create/duplicate/move-parent, valida claves directas y conserva `showHiddenFields`; REST deja que la Local API resuelva el sort default.
- `src/pages/api/admin/reorder.ts` valida Access Control, scope, anchors stale y pertenencia; usa una operación interna rank-only que conserva Versions/Drafts sin validar los campos de contenido.
- `CollectionView.svelte` y `JoinField.svelte` incluyen drag-and-drop optimista, rollback y controles de teclado con anuncio `aria-live`.
- `test/orderable/orderable.int.spec.ts` cubre algoritmo, config, schema, lifecycle, backfill y Versions; ofrece conformance live condicional para PostgreSQL (`DATABASE_URL`) y MongoDB (`MONGO_URI`). Las pruebas live no se ejecutaron al no estar configuradas esas variables; faltan HTTP E2E de la mutation y QA visual/teclado.

## Brechas frente al contrato

| # | Brecha | Requisitos | Impacto |
|---|---|---|---|
| G1 | Configuración y validación para Collection/Join | O1 | ✅ Resuelta en types/config-helpers. |
| G2 | Claves internas inyectadas en schema | O2 | ✅ Resuelta con metadata oculta e índices de adapter. |
| G3 | Generación y lifecycle de claves | O3–O4 | ✅ Resuelta con fractional indexing y backfill lazy. |
| G4 | API para leer/escribir el orden | O5 | ✅ Resuelta en Local API y REST. |
| G5 | Mutation segura por scope | O6 | ✅ Resuelta en la ruta Admin server-side. |
| G6 | UI reordenable Collection/Join | O7 | ✅ Implementada; pendiente QA manual visual/teclado. |
| G7 | Conformance adapters y versions | O8–O9 | ⚠️ Versions/backfill tienen pruebas locales; falta ejecutar PostgreSQL/Mongo live y QA Admin. |

## Implementación

1. **Contrato y config:** `orderable?: boolean` en Collection y Join; validar scope singular y referencias del `on`.
2. **Clave común y schema:** wrappers exportados desde `src/lib/flexi/index.ts`; `_order`/ranks Join inyectados como campos ocultos indexados con sort binario compatible.
3. **Lifecycle y APIs:** create/duplicate/move-parent, backfill lazy, claves directas Local/REST, sorts efectivos y mutation Admin autorizada.
4. **Admin:** handles Collection/Join condicionados al sort manual, actualización optimista, rollback y alternativa de teclado.
5. **Cierre pendiente:** añadir/ejecutar HTTP E2E de Access/scope/anchors, ejecutar `pnpm test:orderable` con `DATABASE_URL` y `MONGO_URI`, y hacer QA visual/teclado Admin; verificar versiones/drafts en adapters live.

## Riesgos y mitigaciones

- **Collation PostgreSQL:** no usar el alfabeto default mixto de Rocicorp. Las claves Flexi usan ASCII ordenado, solo dígitos/minúsculas; SQL usa `COLLATE "C"`, Mongo usa `simple`. La conformance live queda pendiente de ejecutar con las variables de conexión.
- **Join multi-padre:** una clave en el hijo no representa órdenes distintas para varios padres. `on.hasMany` se rechaza; almacenamiento por arista queda fuera de esta fase.
- **Concurrencia:** fractional indexing no elimina colisiones entre writers. La mutation re-lee anchors, valida que no hayan cambiado y responde conflicto recuperable si el scope está obsoleto; `id` es desempate determinista.
- **Claves antiguas ausentes:** backfill lazy, scoped e idempotente; ninguna lectura hace escrituras. Se conserva un orden previo determinista antes de activar handles.
- **Drafts:** el rank es metadata estructural. Se persiste en el target y, si el target tiene un draft activo, también en su snapshot sin validar campos de contenido ni cambiar `_status`; el rango de la fila principal queda sincronizado para el sort SQL/adapter. En un Join no se escribe el padre.
- **Sort/filtros/paginación:** el Admin no ofrece drag con un sort alternativo. Solo se reordenan las filas cargadas; mover entre páginas queda diferido.

## Orden sugerido

1. F1 — tipos, config, restricciones y nombres de campos internos (O1–O2).
2. F2 — fractional-indexing compartido, sort adapters y backfill (O3–O4, O8).
3. F3 — Local API/REST, mutation autorizada y lifecycle (O5–O6).
4. F4 — Collection Admin drag-and-drop (O7).
5. F5 — Join Admin drag-and-drop (O7).
6. F6 — conformance, QA visual/teclado y cierre documental (O8–O9).
