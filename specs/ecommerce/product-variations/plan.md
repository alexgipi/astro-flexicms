# Plan — Variaciones de producto compatibles con Payload

- **Estado:** ✅ Implementado y verificado
- **Última actualización:** 2026-10-20

## Resultado

El modelo activo usa las colecciones `variantTypes`, `variantOptions` y `variants`, con los fields de relación `products.variantTypes`, `variantOptions.variantType`, `variants.product` y `variants.options`. El precio está denominado exclusivamente en EUR (`priceInEUREnabled`, `priceInEUR`, céntimos). El selector de Admin es un componente Svelte específico; no se implementa el registro genérico `admin.components.*`.

## Implementación

- `src/collections/variant-types.ts`, `variant-options.ts` y `variants.ts`: slugs/fields canónicos, relaciones, hooks y extensiones de esta app (`displayAs`, `swatchColor`, `sku`, barcode/imagen y campos internos derivados).
- `src/collections/products.ts`: campos `enableVariants`, `variantTypes`, `variants`, `inventory`, `priceInEUREnabled` y `priceInEUR`, con condiciones del Admin. `products.options` queda solo como columna JSON hidden/write-protected de compatibilidad, fuera del modelo y del API.
- `src/lib/commerce/product-variations.ts`: validación server-side, normalización de claves, combinaciones únicas, precio/inventario EUR y protección de referencias. Drafts permiten configuración de variantes incompleta por defecto; Publish y `drafts.validate: true` validan que haya tipos/opciones.
- `src/pages/admin/c/[collection]/[id].astro` y `create.astro` cargan product/types/options con access server-side y pasan un bootstrap no persistente por `DocForm` → `FieldRenderer` → `VariantOptionsField.svelte`. El SSR pinta labels y valores ya seleccionados; el fetch cliente solo queda de fallback para cambios de producto durante la sesión.
- `src/components/admin/VariantOptionsField.svelte`, `src/pages/api/admin/variant-options.ts` y `src/lib/commerce/variant-option-groups.ts`: carga segura del título de producto y tipos/opciones, un selector por tipo, composición live/read-only de `title` y escritura de IDs en `variants.options`. `src/components/admin/FieldRenderer.svelte` conecta el control solo a ese field y propaga el title al draft.
- Creación contextual desde `products.variants` y `variantTypes.options`: reutiliza `src/lib/admin/join-create-prefill.ts` y el prefill ya integrado en las rutas/Admin.
- `src/lib/commerce/product-variations-migration.ts` y `scripts/migrate-product-variations.ts`: dry-run por defecto; apply transaccional explícito, mapeo EUR sin conversión, archive completo en `product_variations_legacy_backup`, comprobación de conflictos y verificación de destinos.
- `src/lib/commerce/seed-jewelry-products.ts` y `scripts/seed-jewelry-products.ts`: catálogo idempotente a 18,90 EUR, stock inicial cero y protección de SKU/productos conflictivos; test de repetición preserva el inventario ya existente.

## Migración legacy

| Legacy | Destino | Mapeo verificado |
| --- | --- | --- |
| `product_options` | `variantTypes` | `name` humano → `label`; `slug` → `name`; conserva `displayAs`. |
| `product_option_values` | `variantOptions` | `option` → `variantType`; conserva `label`, `value`, `swatchColor` e `image`; regenera `valueKey`. |
| `products.options[]` | `products.variantTypes` | Extrae `row.option`, deduplica solo relaciones válidas y deja de limitar el conjunto de opciones por producto. Los tipos repetidos/relaciones rotas bloquean el apply. La columna vieja se conserva oculta como shim después del archive, no como field público. |
| `product_variants` | `variants` | `optionValues` → `options`; `stock` → `inventory`; `priceMinor` EUR → `priceInEUR` manteniendo céntimos; `compareAtPriceMinor` EUR → `compareAtPriceInEUR`; conserva SKU/estado/barcode/imagen y deriva `title`/`combinationKey`. USD bloquea el apply. |
| Filas de las colecciones/tablas fuente | `product_variations_legacy_backup` | Copia de snapshots por tabla e ID dentro de la misma transacción que el cutover; las tablas legacy no se borran. |

`pnpm run db:migrate-product-variations` solo inspecciona y reporta. `pnpm run db:migrate-product-variations -- --apply` aplica si no hay incidencias, exige un adapter transaccional y verifica el archivo/destinos antes del commit. El dry-run ejecutado en el entorno actual encontró **0 registros legacy**; no fue necesario aplicar escrituras. El field oculto mantiene la columna vieja fuera de la API y evita que el schema push la quite antes de la migración.

## Evidencia

- `pnpm run test:product-variations`: config/nombres, relaciones, CRUD, validaciones negativas, autosave de configuración de variantes incompleta, rechazo al publicar, `drafts.validate: true`, populate, carga de opciones por tipo y seed idempotente.
- `pnpm run test:product-variations`: incluye `scripts/product-variations-migration-test.ts` (mapeo EUR, USD bloqueado, apply, archive, repetición, fallo/rollback y reintento) y `scripts/product-variations-admin-check.ts` (compilación SSR y binding del control).
- `pnpm run test:join-create-prefill`: prefill de `variantOptions.variantType` y `variants.product` al crear desde los joins.
- `pnpm run test:ssr`: checks SSR existentes de formularios/listados/globales.
- `pnpm run typecheck`, `pnpm run build` y dry-run real de `pnpm run db:migrate-product-variations` completados.

## Límites

Matriz/creación automática de combinaciones, carrito, checkout, stock transaccional, conversión de moneda, versiones/drafts de Payload y un sistema global de `admin.components.*` permanecen fuera de alcance.
