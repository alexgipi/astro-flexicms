# Spec RichText Field — FlexiCMS

- **Referencia:** `docs/fields/rich-text.md` (Payload — doc parcial, editor pendiente) y el JSON de ProseMirror que produce Tiptap.
- **Ámbito:** campo `richText`: contenido estructurado producido por un editor WYSIWYG; puede integrar `blocks` como contenido embebido.
- **Última actualización:** 2026-09-30
- **Estado:** editor y persistencia implementados de punta a punta (Admin → Local API → JSONB). Pendiente: validación del documento (`required`/forma), adapter Mongo, integración con `blocks`, render del documento fuera del Admin y `editor.features`.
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
  | Nodos | `doc`, `paragraph`, `text`, `h1`, `h2`, `h3`, `h4`, `h5`, `h6`, `blockquote`, `bulletList`, `orderedList`, `listItem`, `codeBlock`, `horizontalRule`, `hardBreak` |
  | Marks | `bold`, `italic`, `strike`, `code`, `link`, `underline` |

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
- **R3.4** **Pendiente**: MongoDB no tiene caso `richText` en su adapter, a diferencia de `array`/`blocks`.

### R4 — Validación

- **R4.1 — Estado actual:** `src/lib/validation.ts` devuelve `true` para `richText`. **No** se valida la forma del documento en servidor ni en cliente: si se envía una string, se persiste tal cual (sin coerción). Es un hueco conocido, no un comportamiento del contrato.
- **R4.2 — Pendiente:** con `required`, un documento vacío (`null`, o solo nodos sin contenido) debe rechazarse. La normalización de R2.2 ya deja el valor en la forma que este chequeo necesita.

### R5 — Editor en el Admin

- **R5.1** Componentes: `RichTextField.svelte` (adaptador del campo) y `RichTextEditor.svelte` (el editor). `FieldRenderer` los monta para `type: 'richText'` y conecta `oninput` con el draft del documento, de donde sale el PATCH (`DocForm`).
- **R5.2** El editor recibe `value`, `editable`, `id` (para el `<label for>`), `placeholder`, `toolbar` y `customExtensions`, y emite el documento completo en `onupdate`.
- **R5.3** Toolbar configurable con `resolveToolbar()`: `default` (15 items), `minimal` (6) y `none`/`false` (0), o una lista explícita de items. Un item con un comando que el schema no registra no se pinta. La toolbar es una **vista** del schema, no su definición.
- **R5.4** Menú flotante y `DragHandle` en el editor; ambos son de Tiptap, no del campo, y se montan como componentes de `@flexicms/richtext` (`BubbleMenu` y `DragHandle`) en lugar de configurarse como extensiones. El menú se abre **solo con una selección de texto real** (no vacía, con contenido, en un editor editable y sin arrastre en curso): el `DragHandle` despacha una selección de nodo al arrastrar, que no está vacía y lo abriría sobre el bloque que se mueve. El componente es quien arranca su `div` oculto y posicionado (`visibility: hidden`, `position: absolute`) al montar, porque el plugin solo escribe la posición de forma asíncrona y nunca oculta el elemento por su cuenta. El foco no forma parte de la regla: lo resuelve el `blurHandler` del plugin, que mantiene el menú visible mientras la interacción sigue dentro de él.
- **R5.5** El contenido y `editable` se aplican **solo en el montaje**: tras guardar, `DocForm` regenera el draft y un `setContent` posterior movería el cursor; cuando un `condition` oculta el campo, el componente se remonta.
- **R5.6 — Pendiente:** `editor.features` (elegir qué extensiones entran en el schema desde la config) y el render del documento fuera del Admin (vista pública, vista previa). El editor no es degradable a textarea: no hay fallback.

### R6 — Integración con `blocks`

- **R6.1** Nodo de bloque embebido en el editor, con insertar/editar/eliminar reutilizando el editor de bloques del Admin.
- **R6.2** Render del bloque embebido idéntico al de un bloque suelto.

## Ejemplos

### Básico

```ts
{ name: 'content', type: 'richText' }
```

### Con placeholder

```ts
{ name: 'body', type: 'richText', admin: { placeholder: 'Escribe el cuerpo…' } }
```

### Con bloques embebidos (pendiente, R6)

```ts
{
	name: 'body',
	type: 'richText',
	// editor: { features: ['paragraph', 'heading', 'bold', 'link', 'blocks'] },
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
- [ ] Validación del documento y `required` (R4.1/R4.2).
- [ ] MongoDB (R3.4).
- [ ] Integración con `blocks` (R6).
- [ ] Render del documento fuera del Admin y degradación a textarea (R5.6).

## Desviaciones del contrato

- Payload usa Lexical (React). FlexiCMS usa Tiptap/Svelte y persiste el JSON de ProseMirror en lugar de un formato propio, lo que ata el contrato al schema del editor (R2.4).
- La doc de Payload para rich-text es un stub: este spec fija el alcance de FlexiCMS.
- El editor no es degradable a textarea (R5.6): se prioriza el editor real sobre un fallback provisional.
