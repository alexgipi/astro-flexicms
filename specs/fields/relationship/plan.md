# Plan Relationship Field — FlexiCMS

Auditoría de la implementación y brechas restantes frente a `spec.md`.

- **Última actualización:** 2026-12-29
- **Estado:** ✅ Picker Admin actualizado a tags con dropdown, creación/edición en pestaña nueva y drag-and-drop; `relationTo` tipado con `CollectionSlug` (2026-12-29); pendientes cobertura HTTP/UI completa, round-trip PostgreSQL/MongoDB y migración simple→polimórfica.
- **Prerrequisitos:** campos comunes (`../common/`) y motor de depth (`../../queries/depth/`).

## Estado verificado

- `RelationshipFieldType` usa `relationTo: CollectionSlug | CollectionSlug[]` (degrada a `string | string[]` sin tipos generados), `hasMany`, `maxDepth`, `filterOptions`, `sortOptions` y `admin.isSortable`; `validateConfig` revisa tipos/opciones y existencia de destinos.
- Casting/DB mapping cubre referencias simples y polimórficas, single y multi: PostgreSQL usa `TEXT`, `TEXT[]` o `JSONB`; MongoDB conserva strings/arrays u objetos/arrays.
- Local API valida forma/cardinalidad, destino e ID existente, recorre paths anidados y ejecuta `filterOptions` al escribir, también en `updateMany`.
- Populate resuelve referencias simples/polimórficas con `depth`, `maxDepth` y select. Con `overrideAccess: false`, aplica el `access.read` del destino y omite documentos no legibles.
- `RelationshipField.svelte` presenta tags editables/quitable, drag-and-drop (con alternativa de teclado), caret con dropdown flotante y búsqueda; las opciones seleccionadas se excluyen. El botón `+` crea en la colección activa en pestaña nueva. `admin.isSortable: false` inhabilita el arrastre.
- `GlobalView` proporciona el slug del global como propietario del field; `POST /api/admin/relationship-field/options` resuelve owners de collections o globals, aplica filtros/orden server-side y utiliza Local API con `overrideAccess: false` para candidatos y selecciones existentes.
- `test/rest-api/endpoints-test.int.spec.ts` verifica por HTTP que el picker resuelva un field relationship de `site_settings` y devuelva sus destinos y selección hidratada.
- `test/fields/relationship-runtime-test.int.spec.ts` cubre config, casting, forma de valores, filtros, referencias inválidas (incluidas anidadas), mapeo PostgreSQL, parseo de valores legacy y populate/access con adapter simulado. No ejercita los adapters reales ni el endpoint/componente Admin.
- `test/astro/ssr/relationship-field-hydration-check.spec.ts` compila SSR `RelationshipField.svelte` y verifica hidratación ID-only y aserciones estáticas de tags, dropdown, exclusión de seleccionados, drag-and-drop y enlaces de edición/creación.

## Brechas restantes

| Prioridad | Brecha | Impacto |
| --- | --- | --- |
| P1 | Tests HTTP/UI del endpoint y picker | No hay regresión automatizada de búsqueda, filtros, sorting, permisos ni interacciones del componente. |
| P1 | Round-trip PostgreSQL/MongoDB | El test runtime no verifica insertar, actualizar y volver a consultar el payload en los adapters reales. |
| P2 | Migración al cambiar esquema simple → polimórfico en PostgreSQL | El tipo pasa de `TEXT`/`TEXT[]` a `JSONB`; `ensureColumns` no convierte columnas existentes. |
| P2 | Integración de populate/access por Local API/REST | Hay cobertura directa de `populate`, pero falta probar el camino real de operación con permisos y depth anidado. |

## Siguiente orden recomendado

1. Incorporar pruebas de integración con DB PostgreSQL y MongoDB, verificando round-trip de todos los formatos.
2. Probar el endpoint Admin y el flujo del componente; incluir `access.read` denegado, filtro estático/callback, sorting, multi-select y polimorfismo.
3. Decidir/documentar si conversiones de schema simple → polimórfico se soportan automáticamente o requieren migración explícita; implementar/testearla si debe ser transparente.
4. Añadir una operación Local API/REST con populate a profundidad anidada y acceso destino denegado.

## Riesgos y decisiones

- La comprobación de existencia al escribir usa acceso directo al adapter; no filtra según `access.read`. La escritura de una referencia no implica lectura del documento referenciado. Populate y picker sí aplican permisos de lectura cuando el acceso no se sobrescribe.
- `filterOptions` limita candidatos y referencias aceptadas; no sustituye a `access.read`.
- Al faltar populate por profundidad, se conserva el valor almacenado (ID/objeto de referencia); los objetos relacionados denegados se omiten solo en la representación populada.
- En una base existente con relationship simple `hasMany`, ejecutar `pnpm db:migrate-hasmany-arrays` (con backup) para convertir la columna `TEXT` a `TEXT[]`; FlexiCMS no ejecuta esta migración automáticamente.
- El cambio de configuración a polimórfico requiere atención especial en PostgreSQL por el cambio a `JSONB`. No se debe asumir que la adición de columnas existente alterará el tipo.
