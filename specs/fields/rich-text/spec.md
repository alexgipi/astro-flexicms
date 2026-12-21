# Spec RichText Field — FlexiCMS

- **Referencia:** `docs/fields/rich-text.md` (Payload — doc parcial, editor pendiente) y el JSON de ProseMirror que produce Tiptap.
- **Ámbito:** campo `richText`: contenido estructurado producido por un editor WYSIWYG; puede integrar `blocks` como contenido embebido.
- **Última actualización:** 2026-12-20
- **Estado:** contrato implementado de punta a punta (2026-12-17): formato/persistencia/validación, editor Tiptap en el Admin, integración con `blocks` (nodo `flexiBlock`), `editor.features` y UI configurable por grupos (`toolbar`/`bubbleMenu`), iconos `tiptap-icons` portados a Svelte con overrides, menú de inserción con botón **+** y slash `/` (`insertMenu`), y render del documento fuera del Admin (`richTextToHtml`/`RichTextRenderer`). La degradación a textarea queda descartada por contrato (ver R5.6 y Desviaciones).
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

  - El nodo `flexiBlock` (R6) es el bloque embebido del campo `blocks`: atom sin `content`, con los datos en `attrs` usando el shape de una fila de `blocks` (`id: string`, `blockType: string`, `blockName?` y una clave por campo del bloque). El `id` es un UUID persistido que se genera al insertar, se preserva al editar y se deduplica si el documento trae repetidos; el editor solo lo registra si el campo declara `blocks`/`blockReferences`; sin bloques declarados, la validación de servidor lo rechaza (`no declara bloques`) y un `flexiBlock` en un doc guardado se descarta al reabrir, como cualquier nodo fuera del schema (R2.4).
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
  | `admin.initBlocksCollapsed` | richText | `false` | Estado inicial de los `flexiBlock` existentes al cargar. |
  | `admin.insertBlocksCollapsed` | richText | `false` | Estado inicial de los `flexiBlock` recién insertados; no hereda de `initBlocksCollapsed` ni del bloque. |
  | `block.admin.initCollapsed` | block de richText | hereda de `admin.initBlocksCollapsed` | Override del estado inicial del bloque al cargar (solo init; no afecta al insert). |
  | `editor.features` | richText | todo R2.3 | Nodos y marks que entran en el schema del editor (`FeatureId[]` o `'default'`). Ver R5.7. |
  | `editor.toolbar` | richText | `'default'` | Barra superior: preset (`'default'`/`'minimal'`/`'none'`/`false`) o grupos de controles. Ver R5.3 y R5.8. |
  | `editor.bubbleMenu` | richText | `[['bold', 'italic', 'underline', 'link']]` | Menú flotante de selección de texto: grupos de controles inline o `false` para no montarlo. Ver R5.4 y R5.8. |
  | `editor.icons` | richText | `{}` (iconos por defecto del paquete) | Overrides de iconos por ID de control (`Record<string, string>`, SVG en string). Ver R5.9. |
  | `editor.insertMenu` | richText | activo | `false` desactiva el botón **+** y el disparo por `/`; por defecto el menú de inserción se deriva de `features` y `blocks`. Ver R5.10. |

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
- **R5.2** El editor recibe `value`, `editable`, `id` (para el `<label for>`), `placeholder`, `features`, `toolbar`, `bubbleMenu`, `icons`, `customExtensions` (y `blocks`/`mode`/`path` por R6), y emite el documento completo en `onupdate`.
- **R5.3** Toolbar configurable con `resolveToolbar()`: `default` (15 items), `minimal` (6) y `none`/`false` (0), o una lista explícita de controles/grupos (R5.8). Un control cuya feature no está en el schema (R5.7) o cuyo comando no registra no se pinta. La toolbar es una **vista** del schema, no su definición. Un array anidado es un grupo de controles y se pinta con separador respecto a los demás; un array plano se acepta como un único grupo (compat con el `Toolbar` actual). Los controles built-in resuelven su label por el catálogo i18n del Admin y su icono por R5.9 (botón icon-only con el label como `aria-label`/`title`).
- **R5.4** Menú flotante y `DragHandle` en el editor; ambos son de Tiptap, no del campo, y se montan como componentes de `@flexicms/richtext` (`BubbleMenu` y `DragHandle`) en lugar de configurarse como extensiones. El contenido del menú flotante es configurable con `editor.bubbleMenu` (R5.8): grupos con default `[['bold', 'italic', 'underline', 'link']]`, o `false` para no montar el menú. Solo admite controles inline (`bold`, `italic`, `underline`, `strike`, `code`, `link`) y dropdowns que solo contengan esos; cualquier otro control es error de config. El control `link` abre un editor inline de `href` (crear, editar o quitar el mark `link` sobre la selección). El menú se abre **solo con una selección de texto real** (no vacía, con contenido, en un editor editable y sin arrastre en curso): el `DragHandle` despacha una selección de nodo al arrastrar, que no está vacía y lo abriría sobre el bloque que se mueve. El componente es quien arranca su `div` oculto y posicionado (`visibility: hidden`, `position: absolute`) al montar, porque el plugin solo escribe la posición de forma asíncrona y nunca oculta el elemento por su cuenta. El foco no forma parte de la regla: lo resuelve el `blurHandler` del plugin, que mantiene el menú visible mientras la interacción sigue dentro de él.
- **R5.5** El contenido y `editable` se aplican **solo en el montaje**: tras guardar, `DocForm` regenera el draft y un `setContent` posterior movería el cursor; cuando un `condition` oculta el campo, el componente se remonta.
- **R5.6 — Render fuera del Admin.** `richTextToHtml(doc, { renderBlock? })` (`packages/richtext/src/render.ts`, exportado también por `@flexicms/richtext/server`) y `<RichTextRenderer value as="article" />` (`@flexicms/richtext`) renderizan el documento sin DOM ni Tiptap: nodos y marks del vocabulario de R2.3, texto y atributos escapados, `href` de `link` sanitizado (solo `http`/`https`/`mailto`/`tel` y relativos) y `flexiBlock` delegado en `renderBlock(attrs)` (omitido sin callback). El editor **no** es degradable a textarea: no hay fallback.
- **R5.7 — `editor.features` (schema desde config).** `features` es una lista **plana** de `FeatureId` (o `'default'`/omitido = todo el vocabulario de R2.3) que decide qué nodos y marks entran en el schema que monta `RichTextEditor`. Los `FeatureId` son exactamente los nombres de R2.3 y salen de una única lista compartida con `RICH_TEXT_NODES`/`RICH_TEXT_MARKS`:
  - Marks: `bold`, `italic`, `strike`, `code`, `link`, `underline`.
  - Nodos: `h1`…`h6`, `blockquote`, `bulletList`, `orderedList`, `codeBlock`, `horizontalRule`, `hardBreak`.
  - Estructurales, no configurables: `doc`, `paragraph`, `text` (el doc siempre debe poder ser `block+` y el párrafo es el bloque mínimo).
  - `flexiBlock` **no** es una feature: depende de `blocks`/`blockReferences` (R6). Los nombres desconocidos en `features` —incluidos `headings`, `lists` y `flexiBlock`— se rechazan en `defineConfig()`.
  - **Solo recorta el schema del editor, no el contrato de persistencia.** `validateRichTextDoc()` sigue aceptando el vocabulario completo de R2.3: la config no cambia qué es un documento válido ni qué se guarda. Si un documento guardado contiene un nodo deshabilitado en el campo, al reeditarlo el editor lo descarta (R2.4), igual que cualquier nodo fuera de su schema.
  - Recorrido: `RichTextFieldType.editor` (`packages/core/src/flexi/types.ts`) → validación en `config-helpers.ts` → `FormFieldMeta.editor` (JSON serializable, `form-meta.ts`) → `FieldRenderer` → `RichTextField` → `RichTextEditor`.
- **R5.8 — Grupos, controles y selectores de UI.** `editor.toolbar` y `editor.bubbleMenu` comparten el mismo DSL de controles y grupos y referencian las features de R5.7 por su ID. Un **grupo** es un array de controles; la toolbar es un array de grupos (un array plano se acepta como un solo grupo) y el bubble menu, otro array de grupos. Los grupos se pintan separados visualmente (separador / gap), también en el bubble menu.
  - **Control** = `FeatureId` (string: usa el botón built-in de esa feature, con su comando, estado activo, icono por defecto y label i18n), un selector directo (abajo), `{ type: 'dropdown', id, label?, items, icon? }` o un `ToolbarItem` declarativo (`icon?` opcional). En **config** los controles solo son datos JSON-serializables, sin funciones: `isActive`/`isAvailable` con callback siguen existiendo solo en la prop `toolbar` del componente, no en `editor`.
  - **Filtrado:** un control cuya feature no está en el schema (`editor.features`) no se pinta; un ID o comando desconocido se rechaza en `defineConfig()`. Los built-in solo existen para las features que tienen control de editor; las features sin botón (p. ej. `hardBreak`) se pueden deshabilitar en `features`, pero no son un control válido en `toolbar`/`bubbleMenu`.
  - **Selectores directos:** `headings` es un dropdown que lista solo los títulos habilitados en el schema (`h1`…`h6`, nunca `paragraph`; para mezclar párrafo y títulos se usa un dropdown custom) y cuyo trigger muestra el nivel activo; `lists` lista `bulletList`/`orderedList` habilitados y muestra el activo. Ambos son azúcar sobre el mismo primitivo de dropdown, no un segundo mecanismo, y no son válidos dentro de `features`.
  - **Dropdown custom:** `{ type: 'dropdown', id, label?, items, icon? }` con `items: (FeatureId | ToolbarItem)[]`; un solo nivel (sin dropdowns anidados). El trigger muestra el icono del item activo si alguno de sus `items` está activo; si no, su icono propio (`icon` > `editor.icons[id]`), el `label` o un icono genérico (regla completa en R5.9).
  - **Bubble menu:** solo controles inline (`bold`, `italic`, `underline`, `strike`, `code`, `link`) y dropdowns que solo contengan esos; cualquier otro control (títulos, listas, párrafo, `headings`, `lists`) es error de config.
- **R5.9 — Iconos.** Los controles built-in tienen **icono por defecto** y el usuario puede cambiarlos sin dejar de ser JSON-serializable.
  - **Origen de los iconos por defecto:** se copian tal cual del set `tiptap-icons` de `ueberdosis/tiptap-ui-components` —<https://github.com/ueberdosis/tiptap-ui-components/tree/main/apps/web/src/components/tiptap-icons> (licencia MIT © 2025 Tiptap)—, convirtiendo cada componente React `*.tsx` en un componente Svelte 5 `*.svelte` dentro de la nueva carpeta `packages/richtext/src/components/icons/`. La conversión es mecánica y fiel: mismos trazos, `viewBox="0 0 24 24"`, `fill="currentColor"` y atributos SVG; solo cambia el wrapper (props Svelte en lugar de `React.SVGProps`, sin `React.memo`/`displayName`). Se conserva la licencia/atribución MIT (aviso en la carpeta y/o NOTICE del paquete).
  - **Mapa built-in:** `packages/richtext/src/components/icons/index.ts` (o mapa equivalente exportado por `@flexicms/richtext`) expone los componentes y el mapeo de ID de control built-in a icono (`bold` → `BoldIcon`, `h1` → `Heading1Icon`, `paragraph`, `headings`, `lists`, `undo`, `redo`, `addBlock` → `PlusIcon`, …). Toolbar, bubble menu, triggers de dropdown y botón **+** (R5.10) pintan el icono a través de ese mapa.
  - **Overrides:** `editor.icons?: Record<string, string>` (global, por ID de control: feature ID, built-in, ID de selector o de dropdown) e `icon?: string` inline en controles objeto (`ToolbarItem` y objeto `dropdown`). Los valores son SVG en string renderizados con `{@html}`: es configuración del desarrollador, nunca contenido de usuario. Precedencia: `icon` inline > `editor.icons[id]` > icono por defecto del paquete > label textual.
  - **Trigger de dropdown:** si un item del dropdown está activo muestra el icono de ese item (resuelto con la misma cadena); si no hay ninguno activo, el icono propio del dropdown (`icon` > `editor.icons[dropdownId]` > default de `headings`/`lists` > icono genérico) o su `label`. No hay `defaultIcon` aparte: el `icon` del dropdown ES el icono genérico.
  - **Accesibilidad y vista:** botones e items son icon-only por defecto; el label i18n se usa como `aria-label` y `title` (tooltip), y el SVG es decorativo (`aria-hidden="true"`, `focusable="false"`). Personalizar el icono no elimina el label.
  - **Validación:** una clave de `editor.icons` que no corresponda a un control built-in ni a un `id` de dropdown/control presente en `editor` se rechaza en `defineConfig()` (para que un typo como `blod` no pase en silencio).
- **R5.10 — Botón +, menú de inserción y slash `/`.**
  - **Botón + y DragHandle.** Cada nodo de nivel bloque muestra a la izquierda un botón **+** junto al handle de arrastre. Ambos viven en el mismo contenedor flotante que el plugin `DragHandle` posiciona sobre el nodo hovered; el **+** detiene `pointerdown` para no iniciar arrastre. Su icono por defecto es `PlusIcon` del set de R5.9 y se puede sobreescribir con `editor.icons.addBlock`. Con `editor.insertMenu: false` (R2.6) el **+** no se pinta y `/` deja de ser trigger (se escribe normal).
  - **Al pulsar +.** Sobre un nodo con contenido: inserta un `paragraph` vacío inmediatamente después, coloca el cursor en él y abre el menú anclado al cursor/nuevo nodo (no al botón). Sobre un nodo vacío (bloque sin contenido): no crea nodo; abre el menú anclado a ese nodo, que es el objetivo de inserción. Si el menú se cierra sin elegir, el párrafo creado permanece vacío. El menú se posiciona con floating-ui junto al objetivo de inserción, con el mismo patrón de estado inicial oculto (`visibility: hidden`, `position: absolute`) y posicionamiento asíncrono que el bubble menu.
  - **Slash `/`.** En un nodo de bloque vacío, teclear `/` abre el mismo menú. Mientras está abierto, el texto `/…` hasta el cursor en ese nodo es el **query**: se ve en el editor (no hay input de búsqueda visible en el menú) y cada tecla actualiza el filtro. Al elegir un item se elimina el rango `/…` del documento y se aplica el comando del item sobre el nodo objetivo. Al cerrar sin elegir (Esc, click fuera, borrar el `/` o que el cursor salga del nodo) se elimina el rango `/…` y el nodo queda vacío: el trigger nunca se persiste. En nodos con contenido `/` se escribe normal. Si el menú se abrió con **+** y en el párrafo vacío enfocado se teclea `/…`, se filtra por el mismo mecanismo; texto normal que no empieza por `/` cierra el menú y se escribe con normalidad.
  - **Contenido 100 % dinámico.** El menú no se configura con listas de items: se deriva del schema efectivo (`editor.features`, R5.7) y de `blocks`/`blockReferences` (R6). Solo nodos de nivel bloque; nada inline (`bold`, `link`, `hardBreak`, `text`, `listItem`…) y **`paragraph` no es item** (es el bloque por defecto). Cada feature de bloque declara su grupo, icono por defecto, comando y términos de búsqueda en el registro de controles; los labels de grupo e item salen de i18n. Grupos built-in, en este orden, omitiendo items deshabilitados y grupos vacíos: **Lists** (`orderedList`, `bulletList`; `taskList` solo cuando exista como feature), **Basic** (`h1`…`h6` habilitados, `blockquote`, `codeBlock`, `horizontalRule`; `table` solo cuando exista como feature) y **Blocks** (un item por bloque resuelto de `blocks`/`blockReferences`, con su label resuelto; inserta un `flexiBlock` con attrs en blanco como el menú de inserción de R6; el grupo no existe si el campo no declara bloques). `taskList` y `table` no están en el vocabulario R2.3 actual.
  - **Filtro sin input visible.** Query vacío cuando el menú se abre por **+** (lista completa); con `/` es el texto tras `/`. Normalización de query y términos: minúsculas, sin diacríticos y sin espacios/guiones/underscores (`/titulo1` ≡ `/Título 1`). Cada item indexa: `id` de feature, label localizado en el idioma activo, label canónico en inglés, alias singular/plural y sinónimos (p. ej. `heading`/`headings`/`heading1`…, `list`/`lists`, `ordered`/`unordered`/`ul`/`ol`, `block`/`blocks`, `quote`, `code`); los bloques indexan además slug y label. Modos de match por prioridad: exacto con un término/`id` > prefijo de un término > subsecuencia como fallback de último recurso; los empates conservan el orden de declaración. Se muestran los grupos con resultados y, si no hay ninguno, estado vacío i18n ("Sin resultados") con el menú abierto hasta cerrar. Ejemplos: `/` → todo; `/h1` → solo Heading 1; `/he`, `/hea`, `/head`, `/headi`, `/headin`, `/heading`, `/headings` → todos los headings habilitados; `/heading1` → solo Heading 1; `/titulo1` (es) → solo Heading 1; `/list`/`/lists` → ordered y unordered list; `/ul` → unordered list; `/rich` → Rich Content.
  - **Teclado y accesibilidad.** El foco sigue en el editor (no hay input): flechas arriba/abajo mueven el item activo sin mover el cursor, Enter inserta el activo, Esc y click fuera cierran; Backspace edita el query y al borrar `/` se cierra. Lista con roles `listbox`/`option` y `aria-activedescendant`; item activo visible.

### R6 — Integración con `blocks`

- **R6.1 — Nodo de bloque embebido.** El campo declara sus bloques embebibles con `blocks: BlockConfig[]` o `blockReferences: string[]` (paridad con el campo `blocks`, misma resolución vía `resolveBlocks`). La extensión del nodo `flexiBlock` (`packages/astro/src/components/admin/RichText/editor/extensions/Block.ts`) se registra solo con bloques declarados: atom, arrastrable (el `DragHandle` lo mueve como cualquier bloque del documento) y con una attr por campo (unión de todos los bloques del campo) además de `blockType`/`blockName` — `Node.toJSON()` serializa todos los attrs, así que el bloque persiste completo. El NodeView (`BlockNodeView.svelte`) reutiliza el editor del Admin: monta los campos del bloque con el mismo `FieldRenderer` que usa `BlockEditor`, y escribir va por `updateAttributes` → `onUpdate` → `getJSON()`, el camino de siempre (no hay draft del DocForm dentro del nodo). Los bloques, el `mode` y el `path` real del campo llegan al NodeView por `extension.options`, no por context (dentro de un NodeView no hay context del DocForm); el path de cada campo del bloque es `<path>.block.<indicesNodo>.<campo>` (no un `richText` hardcodeado; `indicesNodo` es 0-based y cuenta todos los nodos del `content` del richText —párrafos, listas, headings y bloques—, con camino de índices si el bloque está anidado, p. ej. `2.0`), de modo que funciona con cualquier nombre de field o anidado en contenedores, y los endpoints de relationship/upload/related-form resuelven el field (`findFieldByPath` entiende `richText`, `blockReferences`, contenedores anidados y los marcadores `block`/`content`). El context de i18n sí llega — el editor pasa `getAllContexts()` del Admin al `SvelteNodeViewRenderer`, porque el NodeView se monta como raíz Svelte propia y sin eso `getTranslation()` no encuentra la i18n. Insertar bloques se hace desde el menú de inserción (**+** / slash) con un item por bloque en el grupo **Blocks**; eliminar, desde el menú de acciones del header (reutiliza `RowActionsMenu` como `BlockEditor`). El header reutiliza también `CollapsibleRow` y `BlockRowHeader` (mismo toggle de plegado con `aria-expanded` y paridad visual con el campo `blocks`, sin handle de arrastre propio porque lo arrastra el `DragHandle` del editor; sin número a la izquierda: la posición de nodo se muestra a la derecha del todo, antes del menú de acciones (more), en rojo, solo cuando el bloque tiene errores originados por la validación de submit/servidor (con toast al que asociarlo) y nunca en errores en vivo sueltos) con el mismo comportamiento que `BlockEditor`: es estado de vista por nodo (no viaja en `attrs` ni dispara `getJSON()`/PATCH) y sigue al bloque al reordenarlo con el DragHandle y al editar sus campos. Vive en una `WeakMap<object, boolean>` compartida (`block-collapsed.ts`, módulo aparte porque el `<script>` de un componente Svelte 5 se ejecuta por instancia) indexada por el `Node` de ProseMirror, que sobrevive al recrear el NodeView al mover. El estado inicial configurable separa init e insert: `admin.initBlocksCollapsed` (con override `block.admin.initCollapsed`) aplica a los bloques existentes y `admin.insertBlocksCollapsed` a los recién insertados (ambos default `false`; el insert no hereda del init ni del bloque) y se marca explícitamente en `block-collapsed` antes de montar el NodeView. No se persiste en preferencias.
- **R6.2 — Render y validación idénticos al bloque suelto.** La meta serializa los bloques del richText con el mismo `blockMeta` del campo `blocks` (`form-meta.ts`). En servidor, `defaultValidateType` exige `blockType` ∈ slugs resueltos (y rechaza el `block` si el campo no declara bloques); `validateFieldsData` valida los campos de cada bloque con las mismas reglas que una fila de `blocks` (mismo `block.fields`, errores con path `richBody.block.<n>.campo`, con `n` = índice 0-based del nodo dentro del `content` del documento (cuenta todos los nodos, no solo `flexiBlock`)). `packages/richtext/src/doc.ts` valida la forma (`attrs` objeto con `blockType: string`, sin `content`) y expone `collectRichTextBlocks()` para que core no duplique el recorrido. Un bloque cuenta como contenido para `isEmptyDoc`/`required` (R2.2). `filterOptions` no aplica a los bloques embebidos: su contrato depende de `siblingData` de una fila, que dentro de un documento richText no existe. El populate (`depth`/`maxDepth`) recorre los bloques embebidos (también anidados en otros nodos) y resuelve sus campos `relationship`/`upload` igual que una fila de `blocks`, sin mutar el documento de entrada; cualquier field del CMS funciona dentro del bloque. En el Admin, `formatDraftValue`/`serializeDraftValue` normalizan los `attrs` de cada `flexiBlock` con la meta de su bloque (documentos populados → IDs en el draft y body), igual que una fila de `blocks`, para que guardar no envíe objetos populados. La validación cliente (`collectErrors`) valida todos los campos de los bloques embebidos con paths `<campo>.block.<n>.<campoInterno>` al publicar/guardar explícito. En vivo, al editar un campo dentro de un bloque solo se valida/marca ese campo en ese bloque concreto (el `FieldRenderer` interno del `BlockNodeView`), sin revalidar el resto de bloques ni otros nodos al cambiar el documento; `RichTextField`/`RichTextEditor` pasan el mapa compartido de errores al `BlockNodeView`, que marca el bloque y sus campos al publicar o guardar. `describeFieldErrors` compone la jerarquía `Rich body 03 → Contenido`, igual que `Secciones 01 → Contenido` en el campo `blocks` (índice de dos dígitos como en la UI; el número es el del nodo 1-based en el richText y cuenta todos los nodos, no solo bloques; no se añade el label del tipo de bloque como nivel extra) y el toast general de `DocForm` incluye esos errores junto con el resto del formulario; si el servidor devuelve errores por campo, se usa ese mismo toast en lugar del mensaje simple. El autosave nunca aplica validación de campos ni muestra errores (solo los guardados explícitos/publicación). Evidencia: `test/core/unit/nested-populate.unit.spec.ts`, `test/core/unit/richtext-block-errors.unit.spec.ts` y `test/astro/ssr/richtext-field-check.spec.ts`.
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

### Con toolbar, bubble menu e iconos propios (R5.3/R5.4/R5.8/R5.9)

```ts
{
	name: 'body',
	type: 'richText',
	editor: {
		features: ['paragraph', 'h1', 'h2', 'bold', 'italic', 'underline', 'link', 'bulletList', 'orderedList'],
		icons: { bold: '<svg viewBox="0 0 24 24">…</svg>' },
		toolbar: [
			['headings', 'paragraph'],
			['bold', 'italic', 'underline'],
			['lists'],
		],
		bubbleMenu: [['bold', 'italic', 'underline', 'link']],
	},
}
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
- [x] `flexiBlock.attrs.id` persistido (UUID): generación/preservación/deduplicación en servidor, attr en la extensión Tiptap y draft/serialize del Admin — `test/core/unit/row-ids.unit.spec.ts`, `test/core/integration/row-ids.int.spec.ts`, `test/astro/ssr/richtext-field-check.spec.ts`.
- [x] `editor.features` y UI configurable por grupos: `editor.toolbar` con selectores `headings`/`lists`/dropdown custom y `editor.bubbleMenu` activo por defecto con `bold`/`italic`/`underline`/`link` (R5.3/R5.4/R5.7/R5.8) — `packages/richtext/src/{config,toolbar,extensions}.ts`, `RichTextControls.svelte`, `packages/richtext/src/{config,controls}.test.ts`, `test/core/unit/richtext-editor-config.unit.spec.ts`.
- [x] Iconos por defecto (`tiptap-icons` de `tiptap-ui-components` portados a Svelte en `packages/richtext/src/components/icons/`, MIT), overrides `editor.icons`/inline y precedencia, trigger de dropdown y accesibilidad icon-only (R5.9) — `packages/richtext/src/components/icons/`, `RichTextControls.svelte`, `packages/richtext/src/controls.test.ts`.
- [x] Menú de inserción: botón **+** junto al DragHandle, slash `/` sin input visible con filtro por términos/alias, grupos dinámicos Lists/Basic/Blocks desde `features` y `blocks`, y `editor.insertMenu?: false` (R5.10) — `packages/richtext/src/{insert-menu.ts,InsertMenu.svelte,DragHandle.svelte}`, `RichTextEditor.svelte`, `packages/richtext/src/insert-menu.test.ts`.
- [x] Render del documento fuera del Admin (R5.6) — `packages/richtext/src/render.ts`, `RichTextRenderer.svelte`, `packages/richtext/src/render.test.ts`.
- [x] Degradación a textarea descartada por contrato (R5.6/Desviaciones): se documenta que no hay fallback.

## Desviaciones del contrato

- Payload usa Lexical (React). FlexiCMS usa Tiptap/Svelte y persiste el JSON de ProseMirror en lugar de un formato propio, lo que ata el contrato al schema del editor (R2.4).
- La doc de Payload para rich-text es un stub: este spec fija el alcance de FlexiCMS.
- El editor no es degradable a textarea (R5.6): se prioriza el editor real sobre un fallback provisional.
