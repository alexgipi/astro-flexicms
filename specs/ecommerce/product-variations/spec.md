# Variaciones de producto (contrato compatible con Payload)

- **Ámbito:** modelo de productos y variantes que conserva los slugs de colección y nombres de relaciones de Payload; los fields monetarios se adaptan a EUR. La implementación usa tipos, Local API, hooks y Admin Svelte de FlexiCMS; no porta componentes React de Payload.
- **Última actualización:** 2026-10-20
- **Estado:** ✅ Implementado y verificado. La prueba de migración real se ejecutó en dry-run y no encontró registros legacy que requirieran cutover.

## Nombres canónicos

Los nombres persistidos y visibles en la configuración/API son parte del contrato; no se traducen ni se prefijan:

| Colección | Rol |
| --- | --- |
| `variantTypes` | Tipos de atributo reutilizables, como Color o Talla. |
| `variantOptions` | Valores reutilizables que pertenecen a un tipo, como Negro o XL. |
| `variants` | Combinaciones vendibles concretas de un producto. |

No se usan los slugs `product_options`, `product_option_values` ni `product_variants`, ni el field `variants.optionValues` del esquema anterior. `products.options` no forma parte del contrato público ni del Admin; se conserva solo como field JSON oculto/write-protected para impedir que el schema push borre datos legacy antes de archivarlos.

## Contrato

- **V1 — `variantTypes`:** contiene `label` (texto requerido) y `name` (texto requerido y único). `options` es un `join` a `variantOptions` mediante `on: 'variantType'`, con `maxDepth: 2`.
- **V2 — `variantOptions`:** contiene `variantType` (relación requerida a `variantTypes`, de solo lectura en el Admin y prellenada al crear desde su join), `label` (texto requerido) y `value` (texto requerido). Los valores se comparten entre productos que usan el mismo tipo. La colección permite lectura de catálogo; la escritura sigue sujeta al access configurado.
- **V3 — Configuración de `products`:** el modelo añade `enableVariants`, `variantTypes` (relación `hasMany` a `variantTypes`), `variants` (join a `variants` por `product`), `inventory`, `priceInEUREnabled` y `priceInEUR`. `inventory` es para productos sin variantes. `variantTypes` solo se administra cuando `enableVariants` es true; el join se muestra cuando hay tipos configurados.
- **V4 — Sin subconjuntos por producto:** el producto selecciona tipos, no una lista propia de valores. Para cada tipo seleccionado, todos sus documentos `variantOptions` son candidatos. El field legacy `products.options` no se lee ni escribe como parte del modelo nuevo y permanece oculto/inmutable únicamente como protección de migración.
- **V5 — `variants`:** cada documento tiene `title`, `product` (relación requerida a `products`, en sidebar, solo lectura en el Admin y prellenada al crear desde el join contextual), `options` (field etiquetado `Variant options`, relación `hasMany` requerida a `variantOptions`), `inventory` (número no negativo, default `0`), `priceInEUREnabled` y `priceInEUR` (número no negativo, visible cuando el flag está activo). La app conserva además las extensiones `sku` (único y requerido), `compareAtPriceInEUR`, `active`, `barcode` e `image`. Una variante es un documento independiente y el join del producto se resuelve por `variants.product`.
- **V6 — Selector dinámico del Admin:** el field persistente sigue llamándose `variants.options`. En create desde el join de producto y en edit, Astro precarga server-side el producto, sus `variantTypes` y `variantOptions`; el control Svelte muestra ya en SSR un selector por tipo y la selección guardada. El fetch cliente queda como fallback si cambia el producto durante la sesión. Guarda únicamente IDs en `options`; no crea fields dinámicos ni persiste objetos auxiliares.
- **V7 — Cardinalidad y pertenencia:** cada variante debe seleccionar exactamente un `variantOption` por cada tipo configurado en su producto. Se rechazan valores repetidos, más de un valor del mismo tipo, valores de tipos no seleccionados y variantes incompletas. Al publicar, un producto con `enableVariants: true` debe tener al menos un tipo y cada tipo utilizado debe tener al menos una opción. Con Drafts y `drafts.validate: false`, se pueden guardar configuraciones de variantes incompletas mientras se editan; `drafts.validate: true` conserva la validación estricta también en drafts. La existencia de referencias y la ausencia de IDs duplicados se comprueban siempre.
- **V8 — Combinaciones:** no se permiten dos documentos `variants` para el mismo producto con la misma combinación de opciones, independientemente del orden de los IDs enviados. El Admin da feedback útil; la comprobación server-side es obligatoria y no depende del componente. `combinationKey` es una clave derivada, oculta y única; `variantOptions.valueKey` hace lo mismo para la unicidad del valor dentro de un tipo. Ninguna se incluye en respuestas ordinarias ni es editable.
- **V9 — Título dinámico:** en el Admin, `title` se renderiza inicialmente desde SSR y se actualiza en vivo como `product.title` seguido de las etiquetas seleccionadas, en el orden de `products.variantTypes`, separadas por ` — `. Es solo lectura y no es requerido durante la carga inicial. El servidor recalcula el título en cada create/update y no acepta el title enviado por el cliente como fuente de verdad.
- **V10 — Precio e inventario:** los fields monetarios son `priceInEUREnabled` y `priceInEUR`, tanto en `products` como en `variants`; el inventario sigue siendo `inventory`. Todos los precios están denominados exclusivamente en EUR y `priceInEUR` se almacena como entero en céntimos (por ejemplo, `1890` = 18,90 €). Se rechazan fracciones y negativos. Producto simple usa sus propios datos comerciales; producto con variantes usa los de cada variante. No se añade un field `currency` ni se aceptan precios USD.
- **V11 — Lectura del catálogo:** `products.variantTypes` puede poblarse para renderizar los tipos. `variantTypes.options` y `variants.options` exponen las opciones relacionadas según `depth`. `products.variants` devuelve documentos de `variants`; la relación inversa `variants.product` no se repuebla recursivamente.
- **V12 — Integridad referencial:** no se puede eliminar un producto que tenga variantes; un `variantType` asociado a productos o con valores; ni un `variantOption` utilizado por una variante. No se puede cambiar la lista de tipos de un producto que tenga variantes, mover una opción a otro tipo ni cambiar el producto de una variante si eso deja combinaciones inválidas.
- **V13 — Compatibilidad de la migración:** `pnpm run db:migrate-product-variations` hace dry-run por defecto; `-- --apply` aplica solo si no hay issues. `priceMinor` con `currency: 'EUR'` se mapea sin conversión a `priceInEUR`; los registros USD bloquean la aplicación, no se convierten automáticamente a EUR. La transacción archiva una copia íntegra de cada fila origen en `product_variations_legacy_backup`, crea/migra los destinos y verifica su contenido. No se eliminan tablas legacy ni el field oculto `products.options` durante este cutover.
- **V14 — Verificación:** pruebas cubren configuración/nombres exactos, bootstrap SSR de grupos/selección y composición del title, fallback cliente, prefill contextual, API, validación server-side (incluidos drafts incompletos y publicación estricta), integridad, populate, seed idempotente y migración; pasan `pnpm run test:product-variations`, `pnpm run test:join-create-prefill`, `pnpm run typecheck` y `pnpm run build`.

### Fields que añade `products`

| Field | Tipo/relación | Comportamiento Admin |
| --- | --- | --- |
| `inventory` | `number`, min `0`, default `0` | Condicionado a `!enableVariants`. |
| `enableVariants` | `checkbox` | Activa el modelo de variantes. |
| `variantTypes` | `relationship` a `variantTypes`, `hasMany` | Visible cuando `enableVariants` es true. |
| `variants` | `join`, collection `variants`, `on: 'product'` | Visible cuando `enableVariants` es true y hay `variantTypes`. |
| `priceInEUREnabled` | `checkbox` | Habilita el precio EUR del producto. |
| `priceInEUR` | `number`, min `0` | Visible cuando `priceInEUREnabled` es true; entero en céntimos de EUR. |

### Fields de las colecciones

| Colección | Fields canónicos |
| --- | --- |
| `variantTypes` | `label`, `name`, `options` (`join` a `variantOptions`, `on: 'variantType'`, `maxDepth: 2`), `displayAs` (extensión de la app). |
| `variantOptions` | `variantType`, `label`, `value`, `swatchColor`, `image`, `valueKey` (oculto/derivado). |
| `variants` | `title`, `product`, `options` (`relationship` a `variantOptions`, `hasMany`), `inventory`, `priceInEUREnabled`, `priceInEUR`, `sku`, `compareAtPriceInEUR`, `active`, `barcode`, `image`, `combinationKey` (oculto/derivado). |

`displayAs`, `swatchColor`, `image`, `sku`, `compareAtPriceInEUR`, `active` y `barcode` son extensiones explícitas de esta app; no sustituyen ni renombran el contrato canónico. `valueKey` y `combinationKey` son exclusivamente internos. El field legacy `stock` pasa a llamarse `inventory`, `priceMinor` EUR pasa a `priceInEUR` y `compareAtPriceMinor` EUR pasa a `compareAtPriceInEUR`; el field legacy `currency` desaparece porque el modelo destino es EUR-only.

## Fuera de alcance

- Generar automáticamente el producto cartesiano de opciones o editar combinaciones en una matriz inline. Las variantes se crean como documentos individuales.
- Implementar un registro general de `admin.components.*` o portar componentes React de Payload. Solo se necesita el control Svelte específico de `variants.options`.
- Carrito, checkout, reservas/movimientos transaccionales de stock, búsqueda facetada de catálogo y conversión de divisas.
- Versions/drafts/autosave de Payload mientras FlexiCMS no implemente su infraestructura de versions.
- Añadir campos de negocio que no estén en el contrato Payload sin acordarlos como extensiones de la aplicación.

## Definition of Done

- [x] Contrato reescrito con slugs de colección, fields y relaciones canónicos de Payload.
- [x] Colecciones `variantTypes`, `variantOptions` y `variants` configuradas con los fields definidos arriba.
- [x] `products` usa `variantTypes` relationship y `variants` join; se retira el array legacy `options` del contrato activo.
- [x] Selector Admin Svelte en `variants.options`, con un control por tipo y persistencia de IDs.
- [x] `title` se compone en vivo en el draft, es solo lectura en el Admin y se recalcula server-side en cada escritura.
- [x] Hooks server-side validan tipos, opciones, cardinalidad, combinaciones y precios sin depender del Admin.
- [x] Integridad referencial protegida en actualización y borrado.
- [x] Migración segura con dry-run, reporte, snapshot transaccional y sin conversión monetaria implícita.
- [x] Seeds y pruebas actualizados al contrato canónico; compilación del selector y prefill Admin cubiertos.
- [x] `pnpm run test:product-variations`, `pnpm run test:join-create-prefill`, `pnpm run typecheck` y `pnpm run build` pasan.
