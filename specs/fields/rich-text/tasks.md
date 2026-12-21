# Tasks RichText Field — FlexiCMS

Checklist de ejecución. Ver `plan.md` para el enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-12-20
- **Estado:** contrato implementado de punta a punta (2026-12-17): editor, persistencia, validación, integración con `blocks` (`flexiBlock`), `editor.features` + UI configurable por grupos (`toolbar`/`bubbleMenu`), iconos `tiptap-icons` portados a Svelte con overrides, menú de inserción con botón **+** y slash `/`, y render del documento fuera del Admin (`richTextToHtml`/`RichTextRenderer`). La degradación a textarea queda descartada por contrato (ver R5.6 y Desviaciones).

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
- [x] `editor` en `RichTextFieldType` + validación en `config-helpers.ts` + `FormFieldMeta.editor` → `FieldRenderer`/`RichTextField`/`RichTextEditor` (R5.7/R5.8) — `packages/core/src/{flexi/types.ts,flexi/config-helpers.ts,flexi/client-field.ts,admin/form-meta.ts}`, `FieldRenderer.svelte`, `RichTextField.svelte`, `RichTextEditor.svelte`, `test/core/unit/richtext-editor-config.unit.spec.ts`
- [x] `editor.features`: lista plana de `FeatureId` o `'default'`; el schema del editor se compone por feature; solo recorta el editor (la validación de servidor sigue con R2.3) (R5.7) — `packages/richtext/src/{config,extensions}.ts`, `packages/richtext/src/config.test.ts`
- [x] Toolbar por grupos: `Toolbar` acepta arrays anidados como grupos; strings = controles built-in; filtrado por schema; labels i18n (R5.3/R5.8) — `packages/richtext/src/toolbar.ts`, `RichTextControls.svelte`, `EditorToolbar.svelte`, `packages/richtext/src/controls.test.ts`
- [x] Selectores: primitivo de dropdown + azúcar `headings`/`lists` (solo habilitados, trigger con el activo) + `{ type: 'dropdown', id, label?, items }` de un nivel (R5.8) — `RichTextControls.svelte`, `toolbar.ts`, `controls.test.ts`
- [x] Bubble menu configurable con `editor.bubbleMenu`: grupos, default `[['bold', 'italic', 'underline', 'link']]`, `false` lo desactiva, solo controles inline, editor de `href` para `link` (R5.4/R5.8) — `RichTextEditor.svelte`, `RichTextControls.svelte`, `controls.test.ts`
- [x] Iconos por defecto: portar a Svelte 5 los iconos necesarios de `tiptap-icons` (`ueberdosis/tiptap-ui-components`, <https://github.com/ueberdosis/tiptap-ui-components/tree/main/apps/web/src/components/tiptap-icons>, MIT) a `packages/richtext/src/components/icons/`, con atribución de licencia y mapa built-in → componente (R5.9) — `packages/richtext/src/components/icons/` (`LICENSE`, `NOTICE.md`, `index.ts`), `config.test.ts`
- [x] Overrides de iconos: `editor.icons` + `icon?` inline en controles objeto/dropdown, precedencia inline > `icons[id]` > default > label, trigger de dropdown activo/inactivo, botones icon-only con `aria-label`/`title` i18n y SVG `aria-hidden`, validación de claves (R5.9) — `RichTextControls.svelte`, `config.ts`, `config.test.ts`, `controls.test.ts`
- [x] Tests: resolución de features/controles/grupos, rechazo de nombres inválidos en config, filtrado por schema, default del bubble menu y precedencia de iconos — `packages/richtext/src/{config,controls}.test.ts`, `test/core/unit/richtext-editor-config.unit.spec.ts`
- [x] Botón **+** junto al DragHandle: mismo contenedor flotante, icono `addBlock` (`PlusIcon`), sin iniciar arrastre; en nodo con contenido inserta `paragraph` vacío después + cursor allí, en nodo vacío no crea nodo; menú anclado al objetivo de inserción con floating-ui y cierre conservando el párrafo vacío (R5.10) — `DragHandle.svelte`, `RichTextEditor.svelte`, `InsertMenu.svelte`
- [x] Menú de inserción dinámico desde `editor.features` + `blocks`/`blockReferences`: grupos Lists/Basic/Blocks en orden, sin `paragraph` ni nodos inline, grupos vacíos omitidos, labels i18n e iconos R5.9; items de bloque aplican su comando y Blocks inserta `flexiBlock` con attrs en blanco (R5.10) — `packages/richtext/src/insert-menu.ts`, `RichTextEditor.svelte`, `insert-menu.test.ts`
- [x] Slash `/` en nodo de bloque vacío sin input visible: query = texto `/…` hasta el cursor, filtro en vivo normalizado (minúsculas, sin diacríticos ni separadores) sobre id/label localizado/label canónico/alias/slug, prioridad exacto > prefijo > subsecuencia, estado vacío i18n y limpieza del rango al elegir o cerrar (nunca se persiste) (R5.10) — `insert-menu.ts`, `RichTextEditor.svelte`, `insert-menu.test.ts`
- [x] Teclado y a11y del menú de inserción: foco en el editor, flechas/Enter/Esc/click fuera, Backspace edita query, roles `listbox`/`option` + `aria-activedescendant` (R5.10) — `InsertMenu.svelte`, `RichTextEditor.svelte`
- [x] `editor.insertMenu?: false` en tipo, validación (`config-helpers.ts`) y `FormFieldMeta.editor` → `RichTextEditor` (desactiva **+** y trigger `/`), y tests de filtrado/inserción (R5.10) — `config.ts`, `RichTextEditor.svelte`, `config.test.ts`, `insert-menu.test.ts`
- [x] Render del documento fuera del Admin (vista pública, vista previa) — `packages/richtext/src/render.ts` (`richTextToHtml`), `RichTextRenderer.svelte`, `packages/richtext/src/render.test.ts`
- [x] Degradación a textarea descartada por contrato (R5.6/Desviaciones): se documenta que no hay fallback

## Fase 4 — Integración con blocks (requiere `../blocks/`)

- [x] Insertar bloques desde el editor + edit/remove (reutiliza `FieldRenderer` del Admin vía NodeView; inserción desde el menú **+**/slash de `RichTextEditor`)
- [x] Render de bloques embebidos idéntico a los bloques sueltos (misma meta `blockMeta`, mismas reglas de validación por bloque)
- [x] Config: `blocks`/`blockReferences` en el tipo + validación de config (`config-helpers.ts`)
- [x] Validación en servidor: forma del nodo (`doc.ts`), `blockType` ∈ slugs y campos delegados (`validation.ts`)
- [x] Corrección (2026-12-17): el nodo embebido se llama `flexiBlock`, no `block` — un tipo llamado igual que un grupo reescribe `content: 'block+'` del doc y todo reemplazo a nivel de doc lanza `contentMatchAt on a node with invalid content`. Regresión: `packages/richtext/src/embedded-node.test.ts`; compat en lectura: `normalizeLegacyBlocks` en `RichTextEditor`; context de i18n para el NodeView vía `getAllContexts()`.
- [x] Plegado del bloque embebido (paridad con `BlockEditor`): toggle + `aria-expanded` en el header del NodeView, body condicional y estado por nodo en `block-collapsed.ts` (sigue al bloque al reordenarlo y al editar sus campos; no toca el documento). `admin.initBlocksCollapsed` (override `block.admin.initCollapsed`) e `admin.insertBlocksCollapsed` separan init e insert (default `false`, sin herencia al insertar). El NodeView reutiliza `CollapsibleRow`, `BlockRowHeader` (extraído de `BlockEditor`, sin número a la izquierda; el número de nodo va a la derecha del todo, antes del menú de acciones (more), en rojo, solo si el error viene de submit/servidor) y `RowActionsMenu` para tener los mismos estilos que el campo `blocks`, sin handle de arrastre propio (`sortable={false}`). Cubierto por `test/astro/ssr/richtext-field-check.spec.ts` y `test/core/unit/collapsed-config.unit.spec.ts`.
- [x] Path de campos de bloques embebidos (relationship/upload/etc.): `findFieldByPath` resuelve `richText` + `block`/`content` + `blockReferences`, los endpoints usan el path real y `BlockNodeView` recibe el `path` del campo desde el `FieldRenderer` (sin `richText` hardcodeado). Cubierto por `test/core/unit/rich-text-field-path.unit.spec.ts`, `test/astro/ssr/richtext-field-check.spec.ts` y el caso live de `test/rest-api/endpoints-test.int.spec.ts`.
- [x] Populate de campos dentro de `group`/`array`/`blocks`/`richText`: `populate()` recorre el árbol de fields, respeta `depth`/`maxDepth`/`select`/`access` y resuelve `relationship`/`upload` dentro de bloques embebidos (también anidados). Evidencia: `test/core/unit/nested-populate.unit.spec.ts`.
- [x] Draft/serialize de `richText` con bloques: `formatDraftValue`/`serializeDraftValue` normalizan `attrs` de cada `flexiBlock` (incluidos nodos anidados) a IDs/refs usando la meta del bloque, evitando que un doc populado falle validación al guardar. Evidencia: `test/astro/ssr/richtext-field-check.spec.ts`.
- [x] Errores de campos de bloques embebidos en validación cliente, UI y toast: path `<campo>.block.<indicesNodo>.<campo>` (número de nodo del richText, no contador de bloques) en cliente/servidor/NodeView, `collectRichTextBlockErrors` en `collectErrors` (valida todos los bloques al publicar/guardar; en vivo solo el campo editado de ese bloque, sin revalidar el resto al cambiar el richText), errores compartidos propagados al `BlockNodeView`, jerarquía en `describeFieldErrors` con índice de dos dígitos (`Rich body 03 → Contenido`, mismo patrón que `Secciones 01 → Contenido`) y toast general de `DocForm` también con errores de servidor. Evidencia: `test/core/unit/richtext-block-errors.unit.spec.ts`, `test/astro/ssr/richtext-field-check.spec.ts`, `test/core/unit/richtext-validation.unit.spec.ts` y `test/core/unit/richtext-field-local-api.unit.spec.ts`.

## Fase 5 — Validación (R4)

- [x] Validar la forma del documento en servidor (nodos conocidos): `validateRichTextDoc` en `packages/richtext/src/doc.ts`, consumida por `defaultValidateType` (`packages/core/src/validation.ts`) vía `@flexicms/richtext/server`
- [x] `required` rechaza el documento vacío (`null` o el doc sin contenido de Tiptap, vía `isEmptyDoc`)
- [x] Pruebas: validador (`packages/richtext/src/doc.test.ts`), reglas del campo (`test/core/unit/richtext-validation.unit.spec.ts`), rechazo en la Local API (`test/core/unit/richtext-field-local-api.unit.spec.ts`)

## Fase 6 — Verificación

- [x] `GET /api/posts` devuelve `content` como documento JSON (cubierto por la Local API: `find` y `findByID` devuelven el objeto intacto)
- [x] Guardar documento inválido devuelve error (Fase 5: `ValidationError` con `field: 'richBody'`)
- [x] Bloque embebido persiste con su `blockType` y se renderiza (Fase 4: `richtext-field-local-api.unit.spec.ts` y `richtext-field-check.spec.ts`)
- [x] `pnpm test:richtext` en verde
