# Tasks Code Field — FlexiCMS

Checklist de ejecución. Ver `plan.md` para el enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-09-19
- **Estado:** ✅ implementado (Oleada A). Pendientes: `admin.editorOptions` y resaltado/etiqueta de `admin.language` en la UI.

## Fase 1 — Tipos (requiere common Fase 1)

- [x] `CodeField` en la unión (`src/lib/flexi/types.ts`)
- [x] `admin.language` tipado (en `CodeAdminOptions`); nota: `admin.editorOptions` pendiente
- [x] Casting/BD reutiliza `text` (`TEXT`/`string`)

## Fase 2 — Validación

- [x] `required` en server y cliente

## Fase 3 — UI

- [x] Textarea monospace con `admin.language` propagado en form-meta — sin archivo `CodeField.svelte` (reutiliza `TextField` con `kind: "textarea"` + `mono`); resaltado/etiqueta del language pendientes
- [x] Resaltado de sintaxis opcional (degrade a textarea sin librería)

## Fase 4 — Verificación

- [x] `GET /api/posts` devuelve `snippet` como string (verificado: migración de columnas + asserts)
- [x] Guardar/persistir código multilinea sin pérdida de saltos (assert añadido)