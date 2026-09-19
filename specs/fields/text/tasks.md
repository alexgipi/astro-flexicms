# Tasks Text Field — FlexiCMS

Checklist de ejecución. Ver `plan.md` para el enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-09-19
- **Estado:** ✅ implementado (Oleada A). Pendientes transversales: layout (`width`/`position`); el renderizador anidado ya está implementado en `common`.

## Fase 1 — Tipos (requiere common Fase 0/1)

- [x] `TextField` y `TextareaField` en la unión (`src/lib/flexi/types.ts`)
- [x] `minLength`/`maxLength` opcionales en `TextField`
- [x] `admin.placeholder`/`admin.autoComplete` en `AdminField` (o en el tipo)
- [x] `admin.rows` en `TextareaField`
- [x] Adaptadores/casting cubren `text`/`textarea`

## Fase 2 — Validación

- [x] Validación default `text(value, args)`: required + min/max
- [x] `textarea` reutiliza la default de `text`
- [x] Validación server en create/update
- [x] Validación cliente en el form (onChange/submit)

## Fase 3 — UI (requiere common Fase 3)

- [x] `TextField.svelte` (input de una línea, placeholder, readOnly, disabled)
- [x] `TextareaField.svelte` (textarea con `rows`)
- [x] Label/description/error desde `FieldWrapper`
- [x] `hidden` oculta el campo (no se renderiza ni valida)
- [ ] `width`/`position` — serializados en `ClientField` pero la UI aún no los aplica (layout pendiente)

## Fase 4 — Comportamiento de form

- [x] `defaultValue` prefill en el form al crear
- [x] `condition` muestra/oculta según `data`/`siblingData`
- [x] `validate` custom serializado se ejecuta en el cliente

## Fase 5 — Verificación

- [x] `GET /api/posts` devuelve `title` como string (verificado en dev server)
- [ ] Crear/editar desde el Admin persiste `text`/`textarea` con su cast — pendiente de e2e con Admin autenticado (el flujo anónimo responde 403)
- [x] `required` bloquea guardar si el valor está vacío (server + cliente, cubierto por asserts)
- [x] `condition` oculta `subtitle` cuando `showSubtitle` es false

## Notas

- Al ser el primer campo, sirvió de referencia para el resto de tipos (checkbox, number, date...).