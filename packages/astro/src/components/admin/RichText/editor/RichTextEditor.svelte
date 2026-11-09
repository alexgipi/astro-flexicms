<script>
  import "./styles.css";
  import { onMount, onDestroy } from 'svelte';
  import { EditorContent, createEditor, EditorToolbar, DragHandle, BubbleMenu, runCommand } from '@flexicms/richtext';
  import StarterKit from '@tiptap/starter-kit';
  import Placeholder from '@tiptap/extension-placeholder';
  import { isTextSelection } from '@tiptap/core';
  import { getTranslation } from '../../../../svelte-i18n.svelte';

  const { t } = getTranslation();

  import { SvelteCounterExtension, SvelteEditableExtension } from './components/SvelteExtension';
  import { H1, H2, H3, H4, H5, H6 } from "./extensions/Headings";

  // interface Props {
  //   /** Documento inicial. `null` arranca con un doc vacío (un `paragraph`). */
  //   value?: RichTextDoc | null;
  //   /** `false` deja el editor en solo lectura. */
  //   editable?: boolean;
  //   /** `id` del elemento editable, para que el `<label for>` del campo lo alcance. */
  //   id?: string;
  //   placeholder?: string;
  //   toolbar?: Toolbar;
  //   customExtensions?: AnyExtension[];
  //   /**
  //    * Emite el documento completo en cada cambio. Se emite el `getJSON()` tal cual
  //    * (objeto plano nuevo en cada llamada): normalizar "vacío" a `null` es decisión
  //    * del campo, no del editor, porque es la política de persistencia.
  //    */
  //   onupdate?: (doc: RichTextDoc) => void;
  // }

  let {
    value = null,
    editable = true,
    id = undefined,
    placeholder = 'Escribe aquí…',
    toolbar = 'default',
    customExtensions = [],
    onupdate = undefined,
  } = $props();

  let editorState = $state({editor: null})

  /**
   * `RichTextDoc` declara la forma mínima del JSON de ProseMirror (`content` sin
   * tipar), así que Tiptap no la reconoce como su `JSONContent`. El solape es
   * correcto —el documento viene de `getJSON()` o es `null`—, pero el compilador no
   * puede saberlo. Sin valor, `''` es lo que deja a Tiptap crear el `paragraph` vacío.
   */
  function toContent(doc) {
    return (doc ?? '');
  }

  /**
   * El menú flotante solo se abre sobre una selección de **texto**.
   *
   * El default de Tiptap solo exige que la selección no esté vacía, y eso es
   * justo lo que produce el `DragHandle`: al empezar el arrastre despacha un
   * `NodeRangeSelection` (o un `NodeSelection` si va con `nested`), que no está
   * vacía y por tanto abriría el menú sobre el bloque que se está moviendo.
   *
   * El foco no se comprueba: el propio plugin lo resuelve (su `blurHandler`
   * mantiene el menú visible mientras la interacción sigue dentro de él) y
   * comprobarlo aquí lo ocultaría justo al pulsar sus propios botones.
   */
  function shouldShow({ editor, state, from, to }) {
    if (editor.view.dragging) return false;
    if (!editor.isEditable) return false;
    if (!isTextSelection(state.selection)) return false;
    if (state.selection.empty) return false;
    return state.doc.textBetween(from, to).length > 0;
  }

  /** `preventDefault` en `mousedown` para que el editor no pierda la selección al pulsar. */
  function bubbleCommand(event, command) {
    event.preventDefault();
    if (!editorState.editor) return;
    runCommand(editorState.editor, command);
  }


  const extensions = [
    StarterKit.configure({
      heading: false
    }),
    H1, H2, H3, H4, H5, H6,
    SvelteCounterExtension,
    SvelteEditableExtension,
    Placeholder.configure({ placeholder: 'Write something...' }),
  ];

  onMount(() => {
    editorState.editor = createEditor(
      {
        extensions: [
          ...extensions,
          ...customExtensions
        ],
        // Solo en el montaje: `editable` y el contenido no se resincronizan luego
        // (tras guardar, `DocForm` regenera el draft y un `setContent` movería el
        // cursor; cuando un `condition` oculta el campo, el componente se remonta).
        content: toContent(value),
        editable,
        editorProps: {
          attributes: {
            class: 'flexitext',
            ...(id ? { id } : {}),
          },
        },
        onUpdate: ({ editor }) => onupdate?.(editor.getJSON()),
        onTransaction: ({ editor }) => {
          // Update the state signal to force a re-render
          editorState = { editor }
        },
      }
    )
  })

  onDestroy(() => {
    editorState.editor?.destroy()
  })
</script>

<div class="rte">


  {#if editorState.editor}
    <EditorToolbar editor={editorState.editor} {toolbar} />

    <EditorContent editor={editorState.editor} />

    <DragHandle editor={editorState.editor}>
        ⋮⋮
    </DragHandle>

    <pre>
        {JSON.stringify(editorState.editor.getJSON(), null, 2)}
    </pre>

    <BubbleMenu
        class="bubble-menu"
        editor={editorState.editor}
        shouldShow={shouldShow}
    >
        <div data-test-id="bubble-menu" class="flex">
              <button type="button" title={t('fields.bold')} aria-label={t('fields.bold')}
                  onmousedown={(e) => bubbleCommand(e, 'toggleBold')}>
                  {t('fields.bold')}
              </button>
        </div>
    </BubbleMenu>
  {/if}


</div>

<style>
  .rte {
      position: relative;
  }

  :global(.flexitext) {
      padding: var(--admin-space-4);
      outline: none;
  }

  :global(.svelte-renderer:first-child > div) {
        margin-top: 0;
  }

  :global(.rtf .drag-handle) {
      margin-left: -5px;
  }

  :global {
      .bubble-menu {
        display: flex;
        gap: 2px;
        padding: 2px;
        border: 1px solid var(--admin-border);
        border-radius: var(--admin-radius-sm);
        background: var(--admin-bg);
        box-shadow: 0 2px 8px rgb(0 0 0 / 0.15);
      }

      .bubble-menu button {
        min-width: 1.75rem;
        padding: 2px 6px;
        border: 0;
        border-radius: 3px;
        background: transparent;
        color: inherit;
        font: inherit;
        cursor: pointer;
      }

      .bubble-menu button:hover {
        background: var(--admin-bg-muted, rgb(0 0 0 / 0.06));
      }
  }
</style>
