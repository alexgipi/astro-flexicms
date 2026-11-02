# Tasks RichText Field — FlexiCMS

Checklist de ejecución. Ver `plan.md` para el enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-09-30
- **Estado:** editor y persistencia implementados de punta a punta (Admin → Local API → JSONB) y formato de documento fijado en R2. Quedan la validación del documento, MongoDB, la integración con `blocks` y el render fuera del Admin.

## Fase 1 — Modelo de documento (R1.1/R1.2/R2)

- [x] `RichTextField` en la unión (`src/lib/flexi/types.ts`) y validado en config
- [x] Formato: JSON de ProseMirror, el que produce el editor (`RichTextDoc` en `packages/richtext/src/doc.ts`)
- [x] Vocabulario explícito de nodos y marks, y `heading` + `attrs.level` descartado en favor de `h1`…`h6`
- [x] Vacío = `null` (no `{ type: 'doc', content: [] }`, que es inválido para ProseMirror)
- [x] Cláusula de estabilidad de nombres de nodo/mark
- [x] Lectura degradada: `docToPlainText` / `plainTextToDoc`
- [ ] Nodo `block` embebido reutilizando el shape de `blocks` (Fase 4)

## Fase 2 — Persistencia (R3)

- [x] Columna `JSONB` en postgres (`packages/db/src/postgres.ts`)
- [x] Casting/serialización: el documento pasa sin transformar; `emptyValue` es `null`
- [x] Ida y vuelta por la Local API (`test/core/unit/richtext-field-local-api.unit.spec.ts`)
- [ ] Objeto nativo en el adapter de MongoDB

## Fase 3 — Editor en el Admin (R5)

- [x] `RichTextField.svelte`: normaliza a `null` y avisa por `oninput`
- [x] `RichTextEditor.svelte`: Tiptap sobre Svelte 5, emite `getJSON()` en cada cambio
- [x] Toolbar configurable (`default` / `minimal` / `none` / lista explícita)
- [x] Menú flotante y `DragHandle` como componentes de `@flexicms/richtext` (`<BubbleMenu>`, `<DragHandle>`)
- [x] Menú flotante solo con selección de texto (la selección de nodo del `DragHandle` no lo abre) y con estado inicial oculto/posicionado
- [x] `placeholder` del campo pasado al editor
- [x] Montado desde `FieldRenderer` y conectado al draft de `DocForm` (persistencia real)
- [x] Tests del formato (`packages/richtext/src/doc.test.ts`) y del cableado (`test/astro/ssr/richtext-field-check.spec.ts`)
- [ ] `editor.features` (elegir extensiones del schema desde la config)
- [ ] Render del documento fuera del Admin (vista pública, vista previa)
- [ ] Degradación a textarea

## Fase 4 — Integración con blocks (requiere `../blocks/`)

- [ ] Insertar bloques desde el editor + edit/remove (reutiliza `BlocksField` admin)
- [ ] Render de bloques embebidos idéntico a los bloques sueltos

## Fase 5 — Validación (R4)

- [ ] Validar la forma del documento en servidor (nodos conocidos)
- [ ] `required` rechaza el documento vacío

## Fase 6 — Verificación

- [x] `GET /api/posts` devuelve `content` como documento JSON (cubierto por la Local API: `find` y `findByID` devuelven el objeto intacto)
- [ ] Guardar documento inválido devuelve error (depende de la Fase 5)
- [ ] Bloque embebido persiste con su `blockType` y se renderiza (depende de la Fase 4)
- [x] `pnpm test:richtext` en verde
