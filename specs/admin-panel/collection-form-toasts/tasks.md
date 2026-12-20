# Tasks — Notificaciones toast del formulario de colección

Checklist de ejecución. Ver `plan.md` para el enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-12-19
- **Estado:** implementado y verificado.

## Fase 1 — Integración de la librería

- [x] Añadir `svelte-sonner` con `pnpm` y actualizar el lockfile.
- [x] Renderizar un único `<Toaster />` en `DocForm.svelte`, con posición `bottom-right`, colores semánticos y sin botón de cierre.
- [x] Mostrar la prop `announce` una única vez después de montar la isla cliente.

## Fase 2 — Éxitos y errores del formulario

- [x] Cambiar `Guardado`, `Archivo quitado` y `announce` a toasts de éxito en los flujos que ya mostraban esos mensajes; conservar sin cambios la recarga de `adminThumbnailFunction`.
- [x] Cambiar el resumen de validación, incompatibilidad de rename/reemplazo y errores de save/delete/remove-upload/duplicate a toasts de error.
- [x] Listar en el toast de validación los campos inválidos con su ruta de labels (`tab → array N → group → campo`) mediante `describeFieldErrors` (`packages/core/src/admin/field-errors.ts`, `FieldErrorList.svelte`, `test/core/unit/field-errors.unit.spec.ts`).
- [x] Preservar los textos de `errorFrom` y de errores de carga parcial.
- [x] Mantener `fieldErrors` inline (tooltip rojo sobre el control, control pintado y badges por tab/array/bloque/collapsible/group) y no emitir toasts desde validación en vivo.
- [x] Eliminar los párrafos globales de `announce`, `message` y `error`, sin añadir éxito a delete/duplicate ni alterar sus redirecciones.

## Fase 3 — Verificación y cierre

- [x] Ampliar el chequeo SSR de `DocForm` para compilar la integración y comprobar el mapeo de notificaciones.
- [x] Hacer robusta ante saltos de línea la aserción existente sobre `preserveJoinValues`.
- [x] `pnpm test:ssr` en verde.
- [x] `pnpm typecheck` en verde.
- [x] `pnpm build` en verde.
- [x] Marcar el DoD y actualizar el estado en `spec.md`, `plan.md`, `tasks.md` y `specs/README.md`.
