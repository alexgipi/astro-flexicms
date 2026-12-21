# Notificaciones toast del formulario de colección

- **Referencia:** [Svelte Sonner](https://svelte-sonner.vercel.app/), componente de notificaciones toast para Svelte.
- **Ámbito:** sustituir los mensajes globales de éxito y error de `src/components/admin/DocForm.svelte` por notificaciones Svelte Sonner. Los errores junto a cada campo permanecen inline.
- **Última actualización:** 2026-12-20
- **Estado:** completado y verificado (Fases 1–3). Ver `plan.md` y `tasks.md`.
- **Dependencias:** formulario `DocForm.svelte`, rutas SSR de create/edit y flujo de verificación de usuarios.

## Requisitos

### T1 — Integración de Svelte Sonner

- **T1.1** Añadir `svelte-sonner` a las dependencias usando `pnpm`.
- **T1.2** Montar un único `<Toaster />` en la isla cliente de `DocForm.svelte`, en la posición `bottom-right` y con colores semánticos. No mostrar un botón de cierre.
- **T1.3** No acceder a APIs del navegador durante SSR. Las notificaciones se emiten en el cliente.

### T2 — Mensajes globales de éxito

- **T2.1** La prop `announce` se muestra como toast de éxito una sola vez al montar el formulario. Debe conservar el texto SSR existente, incluido el aviso de verificación pendiente de usuarios.
- **T2.2** El flujo de guardado de edición que actualmente muestra `Guardado` muestra ese texto como toast de éxito.
- **T2.3** El flujo de retirada de archivo que actualmente muestra `Archivo quitado` muestra ese texto como toast de éxito. Cuando `adminThumbnailFunction` requiere recarga, se conserva la recarga existente sin introducir un mensaje flash.
- **T2.4** No añadir toasts de éxito para eliminar o duplicar: ambas acciones conservan su redirección actual y no tienen un mensaje de éxito en el formulario.

### T3 — Mensajes globales de error

- **T3.1** Un submit que no supera la validación muestra como toast de error el listado de campos inválidos con su jerarquía de labels (`SEO → Título SEO`, `Galería 01 → URL`, `Secciones 01 → Contenido`, `Rich body 03 → Contenido`, `Dirección → Ciudad`), inclusión de tab/array/blocks/group/richText, usando `validation.invalidFields` y el fallback `Corrige los errores marcados en el formulario.` si no hay entradas resueltas. Si el servidor devuelve errores por campo (`errors[].field`), se muestra este mismo toast en lugar del mensaje simple con el primer error.
- **T3.2** Los errores de reemplazo/renombrado incompatible y los errores de red de save, delete, remove-upload y duplicate se muestran como toast de error.
- **T3.3** Se conserva el mensaje obtenido de `errorFrom` y el detalle de cargas parciales; no se reemplaza por un mensaje genérico.
- **T3.4** Los errores de validación específicos por campo siguen visibles inline (caja roja encima del control, control pintado y badges/contadores por tab, array, bloque, collapsible y group). La validación en vivo no genera toasts por cada cambio.

### T4 — Presentación y regresiones

- **T4.1** Se eliminan los párrafos globales inline de `announce`, `message` y `error` para evitar mostrar el mismo feedback dos veces.
- **T4.2** Las toasts se presentan una sola vez por evento; el `announce` SSR no se repite por reactividad o rerender.
- **T4.3** Confirmaciones, redirecciones, permisos, validación, guardado y acciones de upload mantienen su comportamiento actual.

## Definition of Done

- [x] T1: dependencia y `<Toaster />` integrados en `DocForm` sin errores SSR.
- [x] T2: todos los éxitos globales actuales se muestran como toast; delete/duplicate mantienen sus redirecciones sin añadir mensajes.
- [x] T3: errores globales de validación/API se notifican como toast; la validación de formulario lista los campos con error y su jerarquía (`packages/core/src/admin/field-errors.ts`, `test/core/unit/field-errors.unit.spec.ts`); errores por campo permanecen inline en `FieldWrapper.svelte`.
- [x] T4: sin mensajes globales duplicados ni regresiones en create/edit/delete/duplicate/upload.
- [x] `pnpm test:ssr`, `pnpm typecheck` y `pnpm build` en verde.
