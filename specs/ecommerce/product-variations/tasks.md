# Tasks — Variaciones de producto compatibles con Payload

- **Estado:** ✅ Implementado y verificado
- **Última actualización:** 2026-10-20

## Fase 0 — Contrato

- [x] Fijar los slugs `variantTypes`, `variantOptions`, `variants` y el shape canónico en `spec.md`.
- [x] Definir selector dinámico, validaciones, moneda EUR-only, extensiones de app y compatibilidad/migración.

## Fase 1 — Esquema canónico

- [x] Sustituir las colecciones legacy por `variantTypes`, `variantOptions` y `variants`.
- [x] Añadir a `products` `enableVariants`, `variantTypes`, `variants`, `inventory`, `priceInEUREnabled` y `priceInEUR`, con condiciones Admin.
- [x] Configurar `variantTypes.options` como join por `variantType` y `products.variants` como join por `product`.
- [x] Conservar explícitamente extensiones de la app e internals ocultos; quitar el modelo `products.options[]`/`variants.optionValues` del contrato activo.
- [x] Mantener `products.options` únicamente como columna JSON oculta/write-protected de compatibilidad para evitar un drop prematuro del schema push.
- [x] Usar populate estándar para relaciones y no repoblar recursivamente `variants.product`.

## Fase 2 — Selector dinámico del Admin

- [x] Crear `VariantOptionsField.svelte` conectado al draft, errores, disabled y lifecycle del formulario.
- [x] Cargar el producto, tipos y opciones; mostrar un selector por tipo y guardar únicamente IDs en `options`.
- [x] Actualizar `title` en vivo con el título del producto y las labels seleccionadas; mostrarlo read-only y regenerarlo en servidor.
- [x] Resolver carga/errores, orden de tipos y limpieza visible de selecciones que quedan obsoletas al cambiar el producto.
- [x] Precargar tipos/opciones y selección desde Astro en create contextual y edit; mantener fetch cliente como fallback para cambios de producto.
- [x] Prefillear `variants.product` y `variantOptions.variantType` desde sus joins.
- [x] Compilar el componente SSR y cubrir la carga de grupos/pre-fill.

## Fase 3 — Validación e integridad server-side

- [x] Reescribir `src/lib/commerce/product-variations.ts` para los slugs/fields canónicos.
- [x] Validar existencia/pertenencia, exactamente una opción por tipo, valores repetidos, productos y combinaciones duplicadas.
- [x] Validar precios EUR/inventario como enteros no negativos; aceptar el draft numérico string del Admin.
- [x] Permitir configuración de variantes incompleta en drafts con `drafts.validate: false`; validar tipos/opciones al publicar y en drafts con validación explícita (`scripts/product-variations-test.ts`).
- [x] Proteger el update/delete de productos, tipos y opciones contra referencias huérfanas o combinaciones inválidas.
- [x] Cubrir el contrato por Local API; la validación no depende del componente ni del filtro visual.

## Fase 4 — Migración y datos

- [x] Añadir `pnpm run db:migrate-product-variations` en dry-run por defecto y `-- --apply` explícito.
- [x] Preservar IDs/relaciones y archivar snapshots fuente en `product_variations_legacy_backup` antes del cutover.
- [x] Mapear importes EUR conservando céntimos; bloquear USD y datos inválidos sin conversión implícita.
- [x] Hacer apply transaccional/idempotente, detectar conflictos y verificar destinos; probar rollback/reintento.
- [x] Actualizar el seed a los slugs/fields canónicos y precios EUR; verificar repetición y que conserva inventario existente.
- [x] Ejecutar el dry-run real: 0 registros legacy; no se modificó la base de datos.

## Fase 5 — Verificación y cierre

- [x] Actualizar `scripts/product-variations-test.ts` para esquema, CRUD, errores, combinaciones, populate, grupos Admin y seed.
- [x] Añadir checks de migración y compilación SSR del selector.
- [x] Actualizar `spec.md`, `plan.md`, esta checklist y las filas ecommerce de `specs/README.md` con estado/evidencia.
- [x] Ejecutar `pnpm run test:product-variations`, `pnpm run test:join-create-prefill`, `pnpm run test:ssr`, `pnpm run typecheck` y `pnpm run build`.
