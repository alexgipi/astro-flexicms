# Plan Posición de campos en el sidebar del Admin — FlexiCMS

Análisis de las brechas frente al contrato de `spec.md` y enfoque propuesto para implementarlo.

- **Última actualización:** 2026-10-13
- **Estado:** ⚠️ Implementado; pendiente QA visual en navegador.
- **Referencia:** `spec.md`; formulario existente `../collection-form/`.

## Estado actual

- `DocForm.svelte` distribuye los campos raíz entre main y un `<aside>` accesible a la derecha; en móvil apila ambas áreas.
- `FormFieldMeta` recibe `position` desde `client.admin`; omitirla deja el campo en main.
- `AdminField` y `ClientAdminField` usan `'main' | 'sidebar'`, con validación runtime de valores no soportados.
- Draft, validación y envío siguen recorriendo la metadata original, independientemente de la columna.

## Verificación pendiente

1. QA visual en un navegador conectado: confirmar columna derecha en escritorio y apilado en viewport estrecho.

## Implementación realizada

- `src/lib/flexi/types.ts` y `client-field.ts`: contrato tipado opcional `main | sidebar`.
- `src/lib/flexi/config-helpers.ts`: rechaza valores distintos de `main`/`sidebar`.
- `src/lib/admin/form-meta.ts`: copia la posición a `FormFieldMeta`.
- `DocForm.svelte`: deriva las dos listas visuales de los campos raíz; los flujos de datos permanecen sobre `fields`/`effectiveRoot`.
- CSS scoped: dos columnas cuando existe contenido lateral, aside con nombre accesible y breakpoint de una columna.
- `test/astro/ssr/admin-field-sidebar-test.spec.ts` verifica config, serialización, metadata, markup y reglas responsive; está integrado en `pnpm test`.
- Evidencia: `pnpm test:admin-field-sidebar`, `pnpm test:ssr`, `pnpm test:fields:option2`, `pnpm test:access`, `pnpm typecheck` y `pnpm build` pasan.

## Riesgos y decisiones

- Cambiar la unión de `position` es incompatible a nivel de TypeScript para configuraciones que usaran `'left' | 'center' | 'right' | 'fill'`. Esos valores no tienen actualmente un efecto de ubicación en el Admin y no se conservarán como aliases.
- Se migró el uso preexistente `admin.position: 'right'` de `src/collections/variants.ts` a `'sidebar'`.
- La partición debe ser estrictamente visual: filtrar `fields` para `toBody` o validación podría omitir campos del documento.
- Los hijos de layouts/contenedores no deben moverse fuera de su contexto; mover únicamente el nodo raíz evita cambiar paths, condiciones o jerarquía visual.
- En responsive, la secuencia vertical está fijada en main y luego sidebar para mantener un orden de lectura predecible.
- No se pudo hacer QA visual interactivo: no hay un navegador de escritorio conectado a esta sesión.
