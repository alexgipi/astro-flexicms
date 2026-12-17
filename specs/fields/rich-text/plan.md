# Plan RichText Field — FlexiCMS

Análisis de la implementación actual frente al contrato (`spec.md`) y enfoque para completar las brechas.

- **Última actualización:** 2026-12-17
- **Estado:** editor, persistencia, validación e integración con `blocks` implementados de punta a punta (Admin → Local API → JSONB/Mongo, con validación estricta, `required` y nodo `flexiBlock` embebido). Corregido (2026-12-17) el nombre del nodo embebido: `block` colisionaba con el grupo homónimo del doc de Tiptap y rompía el schema (ver "Correcciones"). Quedan `editor.features` y el render fuera del Admin (G7).
- **Prerrequisito:** infraestructura común ✅ + `blocks` ✅ — `blocks` es el ⭐ priorizado del usuario y es la dependencia que abre R6.

## Estado actual (implementado)

- **Formato (R2)**: `RichTextDoc` en `packages/richtext/src/doc.ts` (exportado por `@flexicms/richtext/server`), con `isRichTextDoc`, `isEmptyDoc`, `docToPlainText` y `plainTextToDoc`. El vacío se persiste como `null`.
- **Vocabulario (R2.3)**: verificado contra el schema real que monta el editor: `StarterKit` con `heading: false` + los nodos `h1`…`h6` del paquete. Los títulos son nodos, no `heading` + `attrs.level`.
- **Persistencia (R3)**: JSONB en `packages/db/src/postgres.ts`; `castValue` pasa el valor tal cual y `emptyValue` es `null` (`src/lib/casting.ts`). Ninguna capa intermedia lo transforma.
- **Editor (R5)**: `RichTextEditor.svelte` (Tiptap sobre Svelte 5) con toolbar configurable, menú flotante y `DragHandle`; `RichTextField.svelte` normaliza a `null` y avisa por `oninput`; `FieldRenderer` monta el campo y conecta el draft de `DocForm`, de donde sale el PATCH.
- **Pruebas**: `packages/richtext/src/doc.test.ts` (16) + toolbar, `test/astro/ssr/richtext-field-check.spec.ts` (cableado del campo) y `test/core/unit/richtext-field-local-api.unit.spec.ts` (ida y vuelta por la Local API). `pnpm test:richtext` encadena los checks de la app y la suite del paquete.

## Brechas frente al contrato

| # | Brecha | Requisito | Impacto |
| --- | --- | --- | --- |
| ~~G1~~ | ~~No existe `RichTextField` en la unión~~ | R1 | **Cerrada** (2026-09-27) |
| ~~G2~~ | ~~Sin formato de documento JSON definido~~ | R2 | **Cerrada** (2026-09-30) |
| ~~G3~~ | ~~Sin editor en el Admin~~ | R5 | **Cerrada** (2026-09-30) |
| ~~G4~~ | ~~Sin validación del documento: `validation.ts` devuelve `true` y `required` no se aplica~~ | R4 | **Cerrada** (2026-12-16) |
| ~~G5~~ | ~~MongoDB sin caso `richText` en su adapter~~ | R3.4 | **Cerrada** (2026-12-16) |
| ~~G6~~ | ~~Sin integración con bloques (`blocks` ya está implementado: es la única dependencia que queda por aprovechar)~~ | R6 | **Cerrada** (2026-12-16) |
| G7 | Sin `editor.features` ni render del documento fuera del Admin | R5.6 | UX |

## Enfoque de implementación

- **G4** ✅: `validateRichTextDoc()` vive en `packages/richtext/src/doc.ts` (con el vocabulario `RICH_TEXT_NODES`/`RICH_TEXT_MARKS` exportado por `@flexicms/richtext/server`) y `defaultValidateType` la consume desde `@flexicms/core`: forma estricta del documento y `required` sobre el `null`/`isEmptyDoc` de R2.2. La lista de nodos no se duplica: el paquete del formato es la fuente única.
- **G5** ✅: `richText` entra al grupo de objetos libres del validator de `packages/db/src/mongo.ts` (como `array`/`blocks`), sin transformación. Cubierto con `packages/db/tests/mongo-richtext.test.ts` (driver falsificado, patrón de `mongo-document-options.test.ts`).
- **G6** ✅: nodo `flexiBlock` embebido (renombrado desde `block`, ver Correcciones) que reutiliza el editor de bloques del Admin en lugar de duplicar el render. El campo declara `blocks`/`blockReferences` (paridad con `blocks`); la forma del nodo vive en `packages/richtext/src/doc.ts` (que exporta `collectRichTextBlocks` para que core valide cada bloque con las mismas reglas que una fila de `blocks`); la extensión atom/draggable y su NodeView (`FieldRenderer` por campo, escritura vía `updateAttributes`) viven en `packages/astro`, y la meta se serializa con el mismo `blockMeta` del campo `blocks`. Cubierto por `packages/richtext/src/doc.test.ts`, `test/core/unit/richtext-validation.unit.spec.ts`, `test/core/unit/richtext-field-local-api.unit.spec.ts`, `test/astro/ssr/richtext-field-check.spec.ts` y `packages/richtext/src/embedded-node.test.ts` (regresión del nombre).
- **G7**: `editor.features` decide qué extensiones entran en el schema; como el schema *es* el formato (R2.4), solo puede añadir nodos, nunca renombrar los de R2.3 sin migración.

## Correcciones

- **2026-12-17 — Colisión nombre/grupo del nodo embebido.** El nodo se registraba como `block`, el mismo nombre que el **grupo** `block` que referencia `content: 'block+'` del doc de Tiptap: ProseMirror resuelve el término hacia el *tipo*, el doc deja de aceptar párrafos y todo reemplazo a nivel de doc (el `trailingNode` del StarterKit, el `insertContent` del drawer) lanza `Called contentMatchAt on a node with invalid content` — insertar un bloque era imposible. Fix: el nodo se llama `flexiBlock` (`Block.ts`, vocabulario R2.3, validación y tests); los docs guardados con el nombre viejo se renombran al montar (`normalizeLegacyBlocks` en `RichTextEditor`); y el NodeView recibe el context de i18n del Admin (`getAllContexts()` → `SvelteNodeViewRenderer`), que sin este fix no montaba (`getTranslation()` fuera de la raíz del Admin). Invariante fijado por `packages/richtext/src/embedded-node.test.ts` (Editor real: el doc acepta párrafos y el nodo; con `block` documenta el bug).
- **2026-12-17 — Guardar bloques `richText` con referencias populadas.** El Admin cargaba el documento con `relationship`/`upload` populados dentro de `flexiBlock.attrs` y `formatDraftValue`/`serializeDraftValue` devolvían el `richText` tal cual: al hacer PATCH, el objeto populado llegaba a validación (`La referencia de upload debe ser un ID string`). Fix: `mapRichTextBlocks` (`packages/core/src/admin/field-form.ts`) recorre también nodos anidados y aplica format/serialize de cada campo del bloque con la meta resuelta; cubierto por `test/astro/ssr/richtext-field-check.spec.ts`.
- **2026-12-17 — Populate en contenedores y bloques embebidos.** `populate()` (`packages/core/src/populate.ts`) solo consideraba fields `relationship`/`upload` del nivel superior (layout transparente), así que las referencias dentro de `blocks`, `richText`, `array` o `group` conservaban el ID aunque `defaultDepth: 2` estuviera configurado. Fix: recorrido recursivo del árbol de fields para recoger referencias por field, resolución con las mismas reglas `depth`/`maxDepth`/`select`/`access` y escritura clonando contenedores (incluidos nodos `flexiBlock` anidados), sin mutar la entrada. Cubierto por `test/core/unit/nested-populate.unit.spec.ts`.
- **2026-12-17 — Path de campos dentro de bloques embebidos.** Los endpoints `relationship-field/options`, `upload-field/options` y `related-form` daban 400/ignoraban el field porque `findFieldByPath` no descendía en `richText` y el path quedaba como `richText.block.<n>.<campo>`. Fix: `findFieldByPath` (`packages/core/src/flexi/config-helpers.ts`) ignora índices numéricos y resuelve bloques de `richText` (`resolveBlocks`, `blockReferences`, contenedores anidados y marcador `block`/`content`); los endpoints usan `fieldPath.split('.')` sin duplicar `normalizedPath`; `FieldRenderer` → `RichTextField` → `RichTextEditor` → extensión → `BlockNodeView` propagan el `path` real del campo en lugar de hardcodear `richText`. Cubierto por `test/core/unit/rich-text-field-path.unit.spec.ts`, `test/astro/ssr/richtext-field-check.spec.ts` y el caso live de `test/rest-api/endpoints-test.int.spec.ts`.
- **2026-12-17 — Plegado del bloque embebido.** Faltaba la paridad con `BlockEditor`: `BlockNodeView` renderizaba siempre el `.rtf-block-body` y su header no tenía toggle. Añadido `collapsed` + botón `rtf-block-toggle` (▸/▾, `aria-expanded`) y body condicional, mismo comportamiento que el bloque suelto (estado de vista, no persiste). El estado vive en una `WeakMap<object, boolean>` por `Node` de ProseMirror en un módulo aparte (`block-collapsed.ts`): en Svelte 5 el `<script>` del componente se ejecuta por instancia, así que un mapa local no se compartía y mover un bloque (que recrea el NodeView) desplegaba el plegado; el `Node` sí sobrevive al movimiento (el slice reutiliza la instancia) y al editar campos se re-registra la clave nueva conservando el estado. Cubierto por `test/astro/ssr/richtext-field-check.spec.ts`.

## Orden sugerido

1. Validación del documento + `required` (G4) — cierra el hueco de datos más barato.
2. MongoDB (G5) — paridad de adaptadores.
3. ~~Integración con `blocks` (G6).~~ ✅
4. `editor.features` y render público (G7).

## Verificación

- `pnpm test:richtext` — checks de la app (cableado + Local API) y suite de `@flexicms/richtext`.
- `pnpm --filter @flexicms/richtext typecheck` y `pnpm typecheck`.
- `test/astro/ssr/richtext-field-check.spec.ts` compila el componente en cliente y SSR, y comprueba el cableado completo: `getJSON()` → `oninput` → `emit` → draft.
- `test/core/unit/richtext-field-local-api.unit.spec.ts` comprueba create/find/update con `MemoryDatabase`, incluido el `null` y el JSON plano que espera JSONB.

## Riesgos

- **El schema es el formato**: cambiar una extensión toca datos ya guardados. De ahí la cláusula de estabilidad (R2.4) y el snapshot de vocabulario de R2.3.
- Los bloques dentro del rich text duplicarían render si no se reutiliza el componente de `blocks` (G6).
- Validar el documento contra el schema del editor en el servidor implica duplicar la lista de nodos o extraerla a un módulo compartido; si se hace mal, Admin y servidor aceptan documentos distintos.
