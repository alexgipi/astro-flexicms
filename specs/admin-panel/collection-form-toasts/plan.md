# Plan — Notificaciones toast del formulario de colección

Brechas entre el contrato de `spec.md` y la implementación actual, más el enfoque para cerrarlas.

- **Última actualización:** 2026-12-19
- **Estado:** implementado y verificado.

## Brechas iniciales

- Antes de esta fase, `DocForm.svelte` mostraba `announce`, `message` y `error` en párrafos inline.
- Los errores específicos ya se almacenaban en `fieldErrors` junto a los controles; ese comportamiento debía conservarse.
- La prop `announce` ya llegaba desde SSR después de crear un documento, incluido el flujo `auth.verify`.
- `svelte-sonner` no figuraba en las dependencias del proyecto.

## Enfoque

1. Instalar `svelte-sonner` con `pnpm` y renderizar un solo `<Toaster />` en la isla cliente de `DocForm`.
2. Emitir `announce` una vez al montar el componente; convertir los mensajes de guardado y retirada de archivo a `toast.success`.
3. Convertir el resumen de validación y los errores de todas las acciones a `toast.error`, reutilizando `errorFrom` y los mensajes actuales.
4. Mantener `fieldErrors` inline y quitar los tres párrafos de feedback global para evitar duplicados.
5. Cubrir el render SSR y el mapeo de feedback en la verificación de `DocForm`, y ejecutar typecheck y build.

## Riesgos y mitigaciones

- **Anuncio SSR duplicado:** emitirlo desde `onMount`, no desde un efecto reactivo sin control de repetición.
- **Error de validación poco accionable:** conservar además del toast los errores particulares junto a cada campo.
- **Toast perdido por navegación:** no añadir éxito a delete/duplicate ni alterar redirecciones; se mantiene el comportamiento actual acordado.
- **Suite SSR con aserción sensible a formato:** hacer que el chequeo de `preserveJoinValues` acepte saltos de línea, sin cambiar la lógica verificada.

## Implementación y verificación

- `svelte-sonner` está en las dependencias raíz y `<Toaster position="bottom-right" richColors />` se monta dentro de `DocForm.svelte`.
- `onMount` muestra el anuncio SSR una sola vez; `toast.success` y `toast.error` cubren el feedback global de formulario y acciones.
- `fieldErrors` permanece inline y se eliminan los párrafos globales para evitar duplicados.
- Evidencia: `scripts/ssr-check-docform.ts`, Fase 3 de `tasks.md`, `src/components/admin/DocForm.svelte`, `src/components/admin/FieldErrorList.svelte`, `src/components/admin/{TabsField,ArrayEditor,BlockEditor,CollapsibleField,GroupEditor,FieldWrapper,ErrorPill}.svelte` y `packages/core/src/admin/field-errors.ts` (`test/core/unit/field-errors.unit.spec.ts`, 6 tests).
- Verificación ejecutada: `pnpm test:ssr`, `pnpm typecheck`, `pnpm build` y `pnpm --filter flexicms-test-suite exec vitest run core/unit/field-errors.unit.spec.ts astro/ssr/field-components.spec.ts`.
