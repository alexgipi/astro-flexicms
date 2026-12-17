# Tasks RichText Field — FlexiCMS

Checklist de ejecución. Ver `plan.md` para el enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-12-17
- **Estado:** editor, persistencia, validación e integración con `blocks` implementados de punta a punta (Admin → Local API → JSONB/Mongo, con validación estricta, `required` y nodo `flexiBlock` embebido). El nodo embebido pasó de llamarse `block` a `flexiBlock` (2026-12-17): el nombre original colisionaba con el grupo `block` del doc de Tiptap y rompía el schema del editor (regresión cubierta). Quedan `editor.features` y el render fuera del Admin.

## Fase 1 — Modelo de documento (R1.1/R1.2/R2)

- [x] `RichTextField` en la unión (`src/lib/flexi/types.ts`) y validado en config
- [x] Formato: JSON de ProseMirror, el que produce el editor (`RichTextDoc` en `packages/richtext/src/doc.ts`)
- [x] Vocabulario explícito de nodos y marks, y `heading` + `attrs.level` descartado en favor de `h1`…`h6`
- [x] Vacío = `null` (no `{ type: 'doc', content: [] }`, que es inválido para ProseMirror)
- [x] Cláusula de estabilidad de nombres de nodo/mark
- [x] Lectura degradada: `docToPlainText` / `plainTextToDoc`
- [x] Nodo `block` embebido reutilizando el shape de `blocks` (Fase 4)

## Fase 2 — Persistencia (R3)

- [x] Columna `JSONB` en postgres (`packages/db/src/postgres.ts`)
- [x] Casting/serialización: el documento pasa sin transformar; `emptyValue` es `null`
- [x] Ida y vuelta por la Local API (`test/core/unit/richtext-field-local-api.unit.spec.ts`)
- [x] Objeto nativo en el adapter de MongoDB (`packages/db/tests/mongo-richtext.test.ts`: validator libre, ida y vuelta como objeto BSON, el `null` no viaja)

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

- [x] Insertar bloques desde el editor + edit/remove (reutiliza `FieldRenderer` del Admin vía NodeView; drawer de inserción en `RichTextEditor`)
- [x] Render de bloques embebidos idéntico a los bloques sueltos (misma meta `blockMeta`, mismas reglas de validación por bloque)
- [x] Config: `blocks`/`blockReferences` en el tipo + validación de config (`config-helpers.ts`)
- [x] Validación en servidor: forma del nodo (`doc.ts`), `blockType` ∈ slugs y campos delegados (`validation.ts`)
- [x] Corrección (2026-12-17): el nodo embebido se llama `flexiBlock`, no `block` — un tipo llamado igual que un grupo reescribe `content: 'block+'` del doc y todo reemplazo a nivel de doc lanza `contentMatchAt on a node with invalid content`. Regresión: `packages/richtext/src/embedded-node.test.ts`; compat en lectura: `normalizeLegacyBlocks` en `RichTextEditor`; context de i18n para el NodeView vía `getAllContexts()`.
- [x] Plegado del bloque embebido (paridad con `BlockEditor`): toggle ▸/▾ + `aria-expanded` en el header del NodeView, body condicional y estado por nodo en `block-collapsed.ts` (sigue al bloque al reordenarlo y al editar sus campos; no toca el documento). Cubierto por `test/astro/ssr/richtext-field-check.spec.ts`.
- [x] Path de campos de bloques embebidos (relationship/upload/etc.): `findFieldByPath` resuelve `richText` + `block`/`content` + `blockReferences`, los endpoints usan el path real y `BlockNodeView` recibe el `path` del campo desde el `FieldRenderer` (sin `richText` hardcodeado). Cubierto por `test/core/unit/rich-text-field-path.unit.spec.ts`, `test/astro/ssr/richtext-field-check.spec.ts` y el caso live de `test/rest-api/endpoints-test.int.spec.ts`.
- [x] Populate de campos dentro de `group`/`array`/`blocks`/`richText`: `populate()` recorre el árbol de fields, respeta `depth`/`maxDepth`/`select`/`access` y resuelve `relationship`/`upload` dentro de bloques embebidos (también anidados). Evidencia: `test/core/unit/nested-populate.unit.spec.ts`.
- [x] Draft/serialize de `richText` con bloques: `formatDraftValue`/`serializeDraftValue` normalizan `attrs` de cada `flexiBlock` (incluidos nodos anidados) a IDs/refs usando la meta del bloque, evitando que un doc populado falle validación al guardar. Evidencia: `test/astro/ssr/richtext-field-check.spec.ts`.

## Fase 5 — Validación (R4)

- [x] Validar la forma del documento en servidor (nodos conocidos): `validateRichTextDoc` en `packages/richtext/src/doc.ts`, consumida por `defaultValidateType` (`packages/core/src/validation.ts`) vía `@flexicms/richtext/server`
- [x] `required` rechaza el documento vacío (`null` o el doc sin contenido de Tiptap, vía `isEmptyDoc`)
- [x] Pruebas: validador (`packages/richtext/src/doc.test.ts`), reglas del campo (`test/core/unit/richtext-validation.unit.spec.ts`), rechazo en la Local API (`test/core/unit/richtext-field-local-api.unit.spec.ts`)

## Fase 6 — Verificación

- [x] `GET /api/posts` devuelve `content` como documento JSON (cubierto por la Local API: `find` y `findByID` devuelven el objeto intacto)
- [x] Guardar documento inválido devuelve error (Fase 5: `ValidationError` con `field: 'richBody'`)
- [x] Bloque embebido persiste con su `blockType` y se renderiza (Fase 4: `richtext-field-local-api.unit.spec.ts` y `richtext-field-check.spec.ts`)
- [x] `pnpm test:richtext` en verde
