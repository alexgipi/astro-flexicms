# Spec Orderable — Collections y Join

- **Referencia:** `docs/configuration/collections.md#orderable` y `docs/fields/join.md` (Payload; guía conceptual adaptada a FlexiCMS).
- **Referencias algorítmicas:** [Implementing Fractional Indexing](https://observablehq.com/@dgreensp/implementing-fractional-indexing) (David Greenspan, CC0); [`rocicorp/fractional-indexing`](https://github.com/rocicorp/fractional-indexing) (API JavaScript); implementación de Payload en [`config/orderable`](https://github.com/payloadcms/payload/tree/3.x/packages/payload/src/config/orderable) y [`sanitizeJoinField.ts`](https://github.com/payloadcms/payload/blob/3.x/packages/payload/src/fields/config/sanitizeJoinField.ts). Son referencias, no contratos literales de FlexiCMS.
- **Ámbito:** orden manual de documentos de una Collection y de los documentos relacionados que presenta un Join, con claves de fractional indexing, APIs y Admin.
- **Última actualización:** 2026-12-26
- **Estado:** ✅ Implementada y verificada (2026-12-26): runtime/APIs/Admin, HTTP E2E de la mutation (`test/orderable/reorder-http.int.spec.ts`), conformance live PostgreSQL/MongoDB (`pnpm test:orderable` con DATABASE_URL/MONGO_URI, 3/3) y QA visual/teclado en navegador (drag handles, sort manual/alternativo, alternativa ↑/↓ con `aria-live` y foco retenido, rollback).
- **Relacionado:** [`../fields/join/spec.md`](../fields/join/spec.md), [`../local-api/spec.md`](../local-api/spec.md), [`../rest-api/spec.md`](../rest-api/spec.md), [`../admin-panel/collection-list/spec.md`](../admin-panel/collection-list/spec.md).

## Contexto y decisiones

`orderable` es una capacidad común a Collections y Join, no una propiedad exclusivamente visual del campo Join. Payload la describe en ambos contextos y usa fractional indexing. FlexiCMS aún no la implementa: `Collection` y `JoinFieldType` no exponen `orderable`, `resolveJoins` solo usa el sort configurado, y no hay una utilidad de fractional indexing en el runtime.

Decisiones de FlexiCMS:

1. `Collection.orderable: true` ordena los documentos de la propia colección.
2. `JoinField.orderable: true` ordena los documentos destino de ese Join. El Join sigue siendo virtual: la clave vive en cada documento destino y **no** duplica la relación ni almacena una lista de IDs en el documento padre.
3. Un Join orderable requiere un `on` singular (`hasMany !== true`). Una clave en el documento hijo no puede representar órdenes independientes si el mismo hijo pertenece a varios padres. El orden por arista para relaciones multi-padre queda fuera de la primera versión.
4. El orden de un Join se persiste en el documento destino y se aplica inmediatamente, aunque el documento padre tenga un draft. El update sigue el lifecycle normal del documento destino; no crea una entrada de orden dentro del snapshot del padre.
5. Se usa fractional indexing de claves string lexicográficamente ordenables; no números flotantes ni renumeración completa por cada movimiento.
6. Las escrituras de orden se limitan a las filas reordenadas, salvo el backfill idempotente de claves antiguas.

## Requisitos

### O1 — Configuración

- **O1.1** Una Collection acepta `orderable?: boolean`; el default es `false`.
- **O1.2** Un Join acepta `orderable?: boolean`; el default es `false`.
- **O1.3** `orderable: true` en un Join requiere que su `on` apunte a un campo `relationship`/`upload` singular que pueda referenciar la Collection propietaria del Join. `hasMany: true` y paths dentro de `array`/`blocks` se rechazan en validación de config.
- **O1.4** `orderable` se admite en Collections y Joins soportados por el Admin; no habilita orden en Globals ni en campos Join dentro de estructuras donde el runtime no resuelva Joins.
- **O1.5** `Collection.defaultSort`, `Join.defaultSort` y los sorts explícitos siguen siendo válidos. Cuando no haya sort configurado ni explícito, el orden efectivo es la clave manual. En el Admin, los drag handles solo están activos al ordenar por dicha clave.

### O2 — Persistencia de claves

- **O2.1** Una Collection orderable obtiene el campo interno `_order` de tipo string.
- **O2.2** Cada Join orderable obtiene un campo interno string en su Collection destino. Su nombre se deriva de manera estable y sin colisiones del propietario y del path del Join; el helper público que lo calcula permite usarlo desde Local API y REST.
- **O2.3** Los campos de orden se añaden al schema de ambos adapters, se indexan para sort y se ocultan de los formularios/columnas normales del Admin. La metadata no reemplaza ni altera los campos `relationship`/`upload` del Join.
- **O2.4** El sort interno puede usar el campo aunque el valor no se devuelva como parte de la respuesta normal. Los callers con acceso a campos ocultos pueden leerlo mediante la semántica existente de `showHiddenFields`.
- **O2.5** No se crea un índice único global sobre una clave Join: su significado es relativo al Join y al padre. Las lecturas aplican un desempate estable por `id` si hay claves iguales.

### O3 — Fractional indexing

- **O3.1** La implementación usa `generateKeyBetween(a, b)` para una posición y `generateNKeysBetween(a, b, n)` para inserciones múltiples; la API avanzada se exporta desde FlexiCMS.
- **O3.2** Se adopta explícitamente el alfabeto ASCII ordenado `0123456789abcdefghijklmnopqrstuvwxyz`, pasándolo como `digits` e `intDigits` a la implementación compatible de `fractional-indexing`. No se usa el alfabeto mixto mayúsculas/minúsculas por defecto.
- **O3.3** Las comparaciones en JavaScript son lexicográficas binarias (`<`/`>`), nunca `localeCompare`. PostgreSQL y MongoDB deben producir el mismo orden observable para las claves generadas.
- **O3.4** Las claves de inicio/final y las intermedias siempre satisfacen `a < key < b` con comparación lexicográfica. Los valores suministrados directamente por API deben ser strings válidos para el alfabeto acordado.
- **O3.5** El movimiento ordinario calcula una clave entre sus vecinos y actualiza solo el documento movido. No se reescriben todos los ranks para insertar o mover una fila.
- **O3.6** Fractional indexing no garantiza por sí solo exclusión mutua entre writers concurrentes. La mutation re-lee los anchors y sus claves antes de calcular; el desempate por `id` hace determinista la lectura si dos escrituras producen la misma clave. Un anchor eliminado o movido fuera del scope produce conflicto recuperable, no una escritura en otro scope.

### O4 — Inicialización y lifecycle

- **O4.1** Al crear un documento sin clave explícita, el runtime asigna una clave al final de su scope: colección completa para `_order`, o grupo del mismo padre para un Join.
- **O4.2** Al duplicar un documento, no se copia la clave de orden; la copia recibe una clave nueva al final del scope correspondiente.
- **O4.3** Al cambiar el valor del `on` de un hijo orderable, el hijo entra al final del nuevo scope; no modifica el orden de los otros padres.
- **O4.4** Los documentos existentes sin clave reciben una inicialización lazy, idempotente y scoped antes de la primera escritura de orden. Se conserva su orden efectivo previo: sort configurado si existe, y desempate por `createdAt`/`id` en caso contrario. Una lectura no produce escrituras.
- **O4.5** La mutation Admin de orden solo cambia la clave interna: mantiene el access control, los hooks de cambio, `updatedAt` y Versions/Drafts del documento destino, pero omite las validaciones de campos de contenido (un rank no debe exigir que un draft incompleto sea válido). En Drafts, guarda el rank en el snapshot activo y lo sincroniza en la fila principal usada por el sort; no cambia `_status`. En un Join no actualiza ni versiona el padre.

### O5 — Local API y REST

- **O5.1** Collection `find` y el sort por defecto del listado usan `_order` cuando `orderable` está activo y no se proporciona un sort explícito.
- **O5.2** Un Join orderable usa su clave interna como sort efectivo si no hay `joins[field].sort` ni `defaultSort` explícito. Los sorts explícitos continúan reemplazando el sort por defecto.
- **O5.3** La Local API `create`/`update` y REST `POST`/`PATCH` permiten establecer una clave usando el campo interno y el helper de generación. Sin clave explícita, create aplica O4.1.
- **O5.4** El nombre interno de la clave Join se obtiene con un helper exportado; los clientes no deben reconstruirlo suponiendo una convención privada.
- **O5.5** La operación de drag-and-drop del Admin se resuelve en servidor. El cliente envía IDs/posición relativa, no una clave arbitraria que permita saltarse validación de scope o access.

### O6 — Scope y autorización de reorden

- **O6.1** Reordenar una Collection requiere permiso `update` sobre el documento movido.
- **O6.2** Reordenar un Join requiere `update` del documento padre, permiso de actualización del campo Join y permiso `update` del hijo movido.
- **O6.3** El servidor valida que el hijo movido y el anchor pertenezcan al mismo padre según el `on` configurado. El cliente no puede usar reorden para cambiar la relación.
- **O6.4** Un `where` del Join y los filtros de lectura no permiten mover documentos que el caller no puede leer/actualizar ni inferir IDs ocultos. El scope de orden sigue siendo el padre, no todos los documentos de la colección destino.
- **O6.5** Una ordenación explícita distinta de la clave manual desactiva drag-and-drop. Reordenar aplica solo a las filas cargadas/visibles; mover entre páginas queda fuera de alcance inicial.

### O7 — Admin

- **O7.1** En una Collection orderable, el listado Admin ofrece una columna/indicador de orden y handles de drag para mover filas cuando el sort manual está activo. La cabecera de la columna de orden es un botón con `icon--sort`: al ordenar por otro campo el botón queda inactivo y los drag handles quedan `disabled` (opacidad reducida y cursor `not-allowed`); al pulsarlo se limpia el sort del campo y se restaura el orden manual. Pulsar de nuevo la flecha activa de un campo también desactiva el sort y restaura el orden manual.
- **O7.2** En un Join orderable, la tabla muestra un header de orden y handles en las filas, con el mismo patrón visual, de botón de sort manual y de estado deshabilitado que el listado de Collection.
- **O7.3** El drag-and-drop actualiza la UI optimísticamente; en error restaura el orden previo y muestra feedback accesible.
- **O7.4** El reordenamiento tiene una alternativa accesible por teclado (mover arriba/abajo o interacción equivalente) y comunica la posición nueva mediante `aria-live`.
- **O7.5** Mientras una petición de orden está pendiente, se evita enviar otra acción incompatible para la misma lista. Un fallo no deja la UI en un orden que no esté persistido.

### O8 — Compatibilidad de adapters y límites

- **O8.1** PostgreSQL y MongoDB crean, actualizan, filtran y ordenan claves con el mismo resultado observable.
- **O8.2** Las claves se almacenan como strings; no se depende de coerción numérica ni de la collation case-insensitive de `localeCompare`.
- **O8.3** El backfill de datos existentes es lazy e idempotente; no requiere reescribir todos los documentos en cada inicio de la app.
- **O8.4** Rebalanceo periódico, reordenamiento entre páginas, orden independiente para `on.hasMany`, orden de Globals y GraphQL quedan fuera de la primera versión.

## Definition of Done

- [x] O0: alcance compartido para Collection y Join, scope singular de Join, efecto inmediato de Join y referencias algorítmicas documentados.
- [x] O1: `orderable` tipado y validado para Collection y Join, con restricciones documentadas.
- [x] O2: claves ocultas e indexadas en schema para ambas formas de orden y helper estable para nombres Join.
- [x] O3: fractional-indexing compartido con alfabeto explícito; PostgreSQL ordena con `COLLATE "C"` y MongoDB con collation `simple`.
- [x] O4: create/duplicate/move-parent asignan claves correctamente; backfill de datos existentes determinista, lazy e idempotente.
- [x] O5: Local API y REST respetan sort manual y permiten programar claves; sort explícito conserva prioridad.
- [x] O6: mutation Admin protegida por Access Control y validación de pertenencia/scope.
- [x] O7: drag-and-drop optimista de Collection y Join, rollback de error y alternativa accesible por teclado con `aria-live` (flechas ↑/↓ en el handle enfocado, foco restaurado tras el refresco y anuncio de posición nueva; QA navegador 2026-12-26).
- [x] O8: conformance live PostgreSQL/MongoDB para sort; lifecycle Versions/Drafts del target cubierto por pruebas locales y live (`pnpm test:orderable` con DATABASE_URL/MONGO_URI, 3/3; `versions-adapter.int.spec.ts` PG+Mongo).
- [x] O9: `pnpm test:orderable`, `pnpm test:ssr`, typecheck y `pnpm build` pasan; HTTP E2E de la mutation (`test/orderable/reorder-http.int.spec.ts`, 6 tests), QA visual/teclado y conformance live; documentos sincronizados.

## Decisiones y límites

- La especificación conceptual de Greenspan explica la generación de claves fraccionarias; la librería Rocicorp es la referencia de API. FlexiCMS fija el alfabeto explícitamente para mantener una ordenación compatible con PostgreSQL y MongoDB.
- El Join sigue siendo virtual. La única persistencia nueva en Join es la clave de orden en el documento relacionado, no una segunda representación de la relación.
- Ordenar desde un Join con Drafts en el padre cambia el orden del documento relacionado inmediatamente. Esto es una decisión de producto aprobada; no se espera a publicar el padre.
- El Admin solo ofrece drag cuando la lista está ordenada por la clave manual y opera sobre las filas cargadas. No se promete mover entre páginas en esta versión.
- La referencia Payload guía el comportamiento, pero FlexiCMS define sus propios nombres internos, APIs, validación y lifecycle bajo su arquitectura Astro/TypeScript.
