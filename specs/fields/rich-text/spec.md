# Spec RichText Field — FlexiCMS

- **Referencia:** `docs/fields/rich-text.md` (Payload — doc parcial, editor pendiente) y el JSON de ProseMirror que produce Tiptap.
- **Ámbito:** campo `richText`: contenido estructurado producido por un editor WYSIWYG; puede integrar `blocks` como contenido embebido.
- **Última actualización:** 2026-12-17
- **Estado:** editor, persistencia, validación e integración con `blocks` implementados de punta a punta (Admin → Local API → JSONB/Mongo, con validación estricta, `required` y bloques embebidos). El nodo embebido se llama `flexiBlock` (2026-12-17: el nombre original `block` colisionaba con el grupo homónimo del doc de Tiptap y rompía el schema — ver R2.3). Pendiente: `editor.features` y el render del documento fuera del Admin.
- **Prerrequisitos:** `specs/fields/common/spec.md` (✅) y `specs/fields/blocks/spec.md` (✅, para la integración de R6).

## Contexto

El doc de referencia de Payload es un stub y allí el editor es Lexical/React. FlexiCMS usa **Tiptap 3 sobre Svelte 5** (`@flexicms/richtext`) y, en vez de inventar un formato propio, persiste **el JSON de ProseMirror que produce el propio editor**: `editor.getJSON()`. Eso fija una consecuencia importante y a menudo malentendida: **el formato persistido y el schema del editor son la misma cosa**. No hay un formato intermedio agnóstico que traducir, pero tampoco hay margen para cambiar los nombres de nodo sin tocar los datos ya guardados (ver R2.4).

## Requisitos

### R1 — Tipo

```ts
interface RichTextField extends FieldBase {
	name: string;
	type: 'richText';
}
```

- **R1.1** El valor es un documento JSON (`object`) o `null` cuando no hay contenido. En la API se expone tal cual: no se serializa a string ni se envuelve.
- **R1.2** Con la integración de `blocks` (R6), el documento puede embebir bloques con el mismo shape que el campo `blocks`.

### R2 — Formato del documento (JSON de ProseMirror)

- **R2.1 — Raíz.** El documento es el `getJSON()` de Tiptap: `{ type: 'doc', content: Node[] }`. El tipo TS es `RichTextDoc` (`packages/richtext/src/doc.ts`, exportado por `@flexicms/richtext/server`), que declara solo la forma mínima (`type: 'doc'`, `content?: unknown[]`): el tipado fuerte del schema vive en el paquete del navegador.
- **R2.2 — El vacío es `null`, no un documento sin contenido.** El schema de ProseMirror exige `block+` en `doc`, así que **`{ type: 'doc', content: [] }` es inválido**. Un editor recién montado devuelve `{ type: 'doc', content: [{ type: 'paragraph' }] }`, que tampoco significa "vacío" para el campo. `RichTextField` normaliza con `isEmptyDoc()` y emite `null` en ese caso, que es el `emptyValue` del tipo en `src/lib/casting.ts`. Así el documento vacío es indistinguible del ausente y `required` puede rechazarlo (R4.2). La comprobación es conservadora: un documento con un nodo sin texto (una imagen, un bloque) **sí** tiene contenido y se persiste entero.
- **R2.3 — Vocabulario.** Los nombres de nodo y mark del schema actual (verificado contra el schema que monta `RichTextEditor`):

  | Clase | Nombres |
  | --- | --- |
  | Nodos | `doc`, `paragraph`, `text`, `flexiBlock`, `h1`, `h2`, `h3`, `h4`, `h5`, `h6`, `blockquote`, `bulletList`, `orderedList`, `listItem`, `codeBlock`, `horizontalRule`, `hardBreak` |
  | Marks | `bold`, `italic`, `strike`, `code`, `link`, `underline` |

  - El nodo `flexiBlock` (R6) es el bloque embebido del campo `blocks`: atom sin `content`, con los datos en `attrs` usando el shape de una fila de `blocks` (`blockType: string`, `blockName?` y una clave por campo del bloque). El editor solo lo registra si el campo declara `blocks`/`blockReferences`; sin bloques declarados, la validación de servidor lo rechaza (`no declara bloques`) y un `flexiBlock` en un doc guardado se descarta al reabrir, como cualquier nodo fuera del schema (R2.4).
  - **El nombre del nodo no puede coincidir con un grupo del schema** (`block`, `inline`): el `doc` de Tiptap declara `content: 'block+'`, donde `block` es el **grupo** de nodos de nivel bloque, y ProseMirror resuelve el término de la expresión hacia el *tipo* con ese nombre cuando existe. Con el nombre original (`block`) el doc dejaba de aceptar párrafos y todo reemplazo a nivel de doc (incluido el `trailingNode` del StarterKit) lanzaba `Called contentMatchAt on a node with invalid content`. El invariante está fijado por `packages/richtext/src/embedded-node.test.ts` (regresión con `Editor` real). Renombrar de `block` a `flexiBlock` (2026-12-17) no exigió migración: la inserción nunca llegó a persistir con el nombre roto, y los documentos que por cualquier vía llevaran `block` se renombran al montar el editor (`normalizeLegacyBlocks` en `RichTextEditor`).

  - **Los títulos son nodos `h1`…`h6`, no `heading` con `attrs.level`.** El `heading` de `StarterKit` está desactivado en el editor y se usan los nodos propios del paquete (`packages/richtext/src/extensions/Headings.ts`). Un documento con `{ type: 'heading', attrs: { level: 1 } }` **no** es un documento válido de este campo: no lo produce el editor y no lo sabe leer.
  - `link` es un mark con `attrs` (`{ type: 'link', attrs: { href } }`); los demás marks no llevan atributos.
  - `underline` viene incluido en `StarterKit` y por tanto se persiste, aunque hoy no tenga botón en la toolbar: el formato lo fija el schema, no la toolbar (R5.3).
  - Los nodos de NodeView de referencia del editor (`SvelteCounterComponent`, `SvelteEditableComponent`) son **demostración del patrón**, no parte del contrato de FlexiCMS: no se usan en contenido real.
- **R2.4 — Estabilidad de los nombres.** Los nombres de la tabla de R2.3 son contrato de persistencia: se pueden añadir, pero **renombrarlos o eliminarlos es un cambio incompatible** que obliga a migrar los documentos ya guardados. El schema del editor es, por tanto, la fuente de verdad del formato, y cambiar una extensión que añada un nodo cambia el contrato (para mejor, si se añade; para peor, si se toca un nombre existente). Un nodo desconocido en un documento guardado no se renderiza ni se pierde al reeditar: el editor lo descarta porque no está en su schema.
- **R2.5 — Lectura degradada.** `docToPlainText()` (documento → texto, un párrafo por línea) y `plainTextToDoc()` (texto → documento) existen para placeholder, `title` derivado y degradación a textarea. No son ida y vuelta: solo el documento completo, por el editor que lo produjo, vuelve sin pérdida.
- **R2.6 — Opciones.**

  | Opción | Aplica a | Default | Descripción |
  | --- | --- | --- | --- |
  | `admin.placeholder` | richText | — | Placeholder del editor (`Placeholder` de Tiptap; `''` lo desactiva). |
  | `editor` | richText | — | Config del editor. **Pendiente**: `editor.features` no existe todavía (R5.6). |

### R3 — Persistencia

- **R3.1** PostgreSQL mapea el campo a **JSONB** (`packages/db/src/postgres.ts`).
- **R3.2** Casting: `castValue` devuelve el valor tal cual y `emptyValue` es `null` (`src/lib/casting.ts`). Ninguna capa intermedia (Local API, `buildRecord`/`buildPatch`, `JSON.stringify` del body del PATCH) transforma el documento.
- **R3.3** Ida y vuelta: lo que sale de `find`/`findByID` es el mismo objeto que se guardó, listo para volver a montarse en el editor. Un documento que no se envía no aparece en la fila.
- **R3.4** MongoDB mapea el campo al grupo de objetos libres de su validator (`json`/`array`/`blocks`/`group` en `packages/db/src/mongo.ts`): objeto BSON nativo, sin transformación. El `null` del vacío no viaja (decisión del adapter: "null y undefined no viajan"), igual que cualquier campo ausente. Cubierto por `packages/db/tests/mongo-richtext.test.ts` (driver falsificado); el comportamiento contra Mongo vivo queda en los condicionales de `test/mongodb-adapter/`.

### R4 — Validación

- **R4.1 — Validación estricta:** `defaultValidateType` (`packages/core/src/validation.ts`) valida la forma del documento en servidor con `validateRichTextDoc()` (`@flexicms/richtext/server`): raíz `doc` con `content` no vacío, nodos y marks del vocabulario de R2.3 (`RICH_TEXT_NODES`/`RICH_TEXT_MARKS`, exportados desde `packages/richtext/src/doc.ts`), `text: string` en los nodos `text`, marks solo sobre nodos `text` y `link` con `attrs.href: string`. Un valor que no es documento (p. ej. una string) o con un nodo desconocido (p. ej. `heading` con `attrs.level`) se rechaza con `ValidationError` en create/update. La lista de nodos vive en el paquete del formato y no se duplica en core.
- **R4.2 — `required`:** rechaza el vacío normalizado de R2.2 (`null`, o el doc de Tiptap sin contenido detectado por `isEmptyDoc()`). Un documento con contenido sin texto (una imagen, un separador) no cuenta como vacío.

### R5 — Editor en el Admin

- **R5.1** Componentes: `RichTextField.svelte` (adaptador del campo) y `RichTextEditor.svelte` (el editor). `FieldRenderer` los monta para `type: 'richText'` y conecta `oninput` con el draft del documento, de donde sale el PATCH (`DocForm`).
- **R5.2** El editor recibe `value`, `editable`, `id` (para el `<label for>`), `placeholder`, `toolbar` y `customExtensions`, y emite el documento completo en `onupdate`.
- **R5.3** Toolbar configurable con `resolveToolbar()`: `default` (15 items), `minimal` (6) y `none`/`false` (0), o una lista explícita de items. Un item con un comando que el schema no registra no se pinta. La toolbar es una **vista** del schema, no su definición.
- **R5.4** Menú flotante y `DragHandle` en el editor; ambos son de Tiptap, no del campo, y se montan como componentes de `@flexicms/richtext` (`BubbleMenu` y `DragHandle`) en lugar de configurarse como extensiones. El menú se abre **solo con una selección de texto real** (no vacía, con contenido, en un editor editable y sin arrastre en curso): el `DragHandle` despacha una selección de nodo al arrastrar, que no está vacía y lo abriría sobre el bloque que se mueve. El componente es quien arranca su `div` oculto y posicionado (`visibility: hidden`, `position: absolute`) al montar, porque el plugin solo escribe la posición de forma asíncrona y nunca oculta el elemento por su cuenta. El foco no forma parte de la regla: lo resuelve el `blurHandler` del plugin, que mantiene el menú visible mientras la interacción sigue dentro de él.
- **R5.5** El contenido y `editable` se aplican **solo en el montaje**: tras guardar, `DocForm` regenera el draft y un `setContent` posterior movería el cursor; cuando un `condition` oculta el campo, el componente se remonta.
- **R5.6 — Pendiente:** `editor.features` (elegir qué extensiones entran en el schema desde la config) y el render del documento fuera del Admin (vista pública, vista previa). El editor no es degradable a textarea: no hay fallback.

### R6 — Integración con `blocks`

- **R6.1 — Nodo de bloque embebido.** El campo declara sus bloques embebibles con `blocks: BlockConfig[]` o `blockReferences: string[]` (paridad con el campo `blocks`, misma resolución vía `resolveBlocks`). La extensión del nodo `flexiBlock` (`packages/astro/src/components/admin/RichText/editor/extensions/Block.ts`) se registra solo con bloques declarados: atom, arrastrable (el `DragHandle` lo mueve como cualquier bloque del documento) y con una attr por campo (unión de todos los bloques del campo) además de `blockType`/`blockName` — `Node.toJSON()` serializa todos los attrs, así que el bloque persiste completo. El NodeView (`BlockNodeView.svelte`) reutiliza el editor del Admin: monta los campos del bloque con el mismo `FieldRenderer` que usa `BlockEditor`, y escribir va por `updateAttributes` → `onUpdate` → `getJSON()`, el camino de siempre (no hay draft del DocForm dentro del nodo). Los bloques, el `mode` y el `path` real del campo llegan al NodeView por `extension.options`, no por context (dentro de un NodeView no hay context del DocForm); el path de cada campo del bloque es `<path>.block.<pos>.<campo>` (no un `richText` hardcodeado), de modo que funciona con cualquier nombre de field o anidado en contenedores, y los endpoints de relationship/upload/related-form resuelven el field (`findFieldByPath` entiende `richText`, `blockReferences`, contenedores anidados y los marcadores `block`/`content`). El context de i18n sí llega — el editor pasa `getAllContexts()` del Admin al `SvelteNodeViewRenderer`, porque el NodeView se monta como raíz Svelte propia y sin eso `getTranslation()` no encuentra la i18n. Insertar abre el mismo drawer de bloques (botón "Insertar bloque" bajo el editor); eliminar, con el ✕ del header del nodo. El header lleva también el toggle de plegado (▸/▾, `aria-expanded`) con el mismo comportamiento que `BlockEditor`: es estado de vista por nodo (no viaja en `attrs` ni dispara `getJSON()`/PATCH) y sigue al bloque al reordenarlo con el DragHandle y al editar sus campos. Vive en una `WeakMap<object, boolean>` compartida (`block-collapsed.ts`, módulo aparte porque el `<script>` de un componente Svelte 5 se ejecuta por instancia) indexada por el `Node` de ProseMirror, que sobrevive al recrear el NodeView al mover.
- **R6.2 — Render y validación idénticos al bloque suelto.** La meta serializa los bloques del richText con el mismo `blockMeta` del campo `blocks` (`form-meta.ts`). En servidor, `defaultValidateType` exige `blockType` ∈ slugs resueltos (y rechaza el `block` si el campo no declara bloques); `validateFieldsData` valida los campos de cada bloque con las mismas reglas que una fila de `blocks` (mismo `block.fields`, errores con path `richBody.content[i].campo`). `packages/richtext/src/doc.ts` valida la forma (`attrs` objeto con `blockType: string`, sin `content`) y expone `collectRichTextBlocks()` para que core no duplique el recorrido. Un bloque cuenta como contenido para `isEmptyDoc`/`required` (R2.2). `filterOptions` no aplica a los bloques embebidos: su contrato depende de `siblingData` de una fila, que dentro de un documento richText no existe. El populate (`depth`/`maxDepth`) recorre los bloques embebidos (también anidados en otros nodos) y resuelve sus campos `relationship`/`upload` igual que una fila de `blocks`, sin mutar el documento de entrada; cualquier field del CMS funciona dentro del bloque. En el Admin, `formatDraftValue`/`serializeDraftValue` normalizan los `attrs` de cada `flexiBlock` con la meta de su bloque (documentos populados → IDs en el draft y body), igual que una fila de `blocks`, para que guardar no envíe objetos populados. Evidencia: `test/core/unit/nested-populate.unit.spec.ts` y `test/astro/ssr/richtext-field-check.spec.ts`.
- Config: los bloques del richText son opcionales, pero si se declaran siguen las mismas reglas que el campo `blocks` (slug string no vacío, sin duplicados, `blocks` y `blockReferences` excluyentes, refs existentes en el registro global — `config-helpers.ts`).

## Ejemplos

### Básico

```ts
{ name: 'content', type: 'richText' }
```

### Con placeholder

```ts
{ name: 'body', type: 'richText', admin: { placeholder: 'Escribe el cuerpo…' } }
```

### Con bloques embebidos (R6)

```ts
{
	name: 'body',
	type: 'richText',
	// Locales…
	blocks: [
		{ slug: 'cta', labels: { singular: 'Cta' }, fields: [{ name: 'label', type: 'text', required: true }] },
	],
	// …o globales (excluyentes con blocks): blockReferences: ['cta'],
}
```

### Documento persistido

```json
{
	"type": "doc",
	"content": [
		{ "type": "h1", "content": [{ "type": "text", "text": "Título" }] },
		{
			"type": "paragraph",
			"content": [
				{ "type": "text", "text": "con ", "marks": [{ "type": "bold" }] },
				{ "type": "text", "text": "enlace", "marks": [{ "type": "link", "attrs": { "href": "https://example.com" } }] }
			]
		}
	]
}
```

## Criterios de aceptación (Definition of Done)

- [x] `RichTextField` en la unión (`src/lib/flexi/types.ts`).
- [x] Formato de documento definido y con vocabulario explícito (R2), incluido el trato del vacío (`null`).
- [x] Persistencia JSONB sin transformación en la capa intermedia (R3.1–R3.3).
- [x] Editor en el Admin que emite el documento y lo persiste vía `DocForm` (R5).
- [x] Pruebas: formato y vacío (`packages/richtext/src/doc.test.ts`), cableado del campo (`test/astro/ssr/richtext-field-check.spec.ts`), persistencia contra la Local API (`test/core/unit/richtext-field-local-api.unit.spec.ts`).
- [x] Validación del documento y `required` (R4.1/R4.2) — `packages/richtext/src/doc.test.ts`, `test/core/unit/richtext-validation.unit.spec.ts` y `test/core/unit/richtext-field-local-api.unit.spec.ts`.
- [x] MongoDB (R3.4) — `packages/db/tests/mongo-richtext.test.ts`.
- [x] Integración con `blocks` (R6) — `packages/richtext/src/doc.test.ts` (nodo `flexiBlock`), `test/core/unit/richtext-validation.unit.spec.ts` (blockType/refs/config), `test/core/unit/richtext-field-local-api.unit.spec.ts` (round-trip y rechazos), `test/astro/ssr/richtext-field-check.spec.ts` (extensión, NodeView, meta serializada), `packages/richtext/src/embedded-node.test.ts` (regresión: el nombre del nodo embebido no puede coincidir con un grupo del schema), `test/core/unit/rich-text-field-path.unit.spec.ts` (resolución de paths dentro de bloques `richText` para cualquier field), `test/core/unit/nested-populate.unit.spec.ts` (populate de relationship/upload en bloques y contenedores).
- [ ] Render del documento fuera del Admin y degradación a textarea (R5.6).

## Desviaciones del contrato

- Payload usa Lexical (React). FlexiCMS usa Tiptap/Svelte y persiste el JSON de ProseMirror en lugar de un formato propio, lo que ata el contrato al schema del editor (R2.4).
- La doc de Payload para rich-text es un stub: este spec fija el alcance de FlexiCMS.
- El editor no es degradable a textarea (R5.6): se prioriza el editor real sobre un fallback provisional.
