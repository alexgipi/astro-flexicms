<script lang="ts">
  import "./styles.css";
  import { onMount, onDestroy, getAllContexts } from 'svelte';
  import { EditorContent, createEditor, EditorToolbar, DragHandle, BubbleMenu, runCommand } from '@flexicms/richtext';
  import StarterKit from '@tiptap/starter-kit';
  import Placeholder from '@tiptap/extension-placeholder';
  import { isTextSelection } from '@tiptap/core';
  import { effectiveFields, formatDraftValue } from '@flexicms/core/admin/field-form';
  import { resolveConfiguredLabel } from '@flexicms/core/flexi/labels';
  import type { FormBlocksMeta } from '@flexicms/core/admin/form-meta';
  import { getTranslation } from '../../../../svelte-i18n.svelte';

  const { t } = getTranslation();
  const translation = getTranslation();

  /** Label visible de un bloque del drawer: el configurado o su slug. */
  function blockLabel(block: FormBlocksMeta) {
    return resolveConfiguredLabel(
      block.label,
      translation.i18n.language,
      translation.i18n.fallbackLanguage,
      block.slug,
    );
  }

  import { SvelteCounterExtension, SvelteEditableExtension } from './components/SvelteExtension';
  import { H1, H2, H3, H4, H5, H6 } from "./extensions/Headings";
  import { createBlockExtension } from './extensions/Block';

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
    blocks = [],
    mode = 'edit',
    path = '',
    onupdate = undefined,
  } = $props();

  /**
   * Context del Admin capturado en la inicialización (getAllContexts solo ve el
   * context durante el init del componente): el NodeView del bloque se monta como
   * raíz Svelte propia y sin esto `getTranslation()` no encuentra la i18n.
   */
  const adminContext = getAllContexts();

  /**
   * R6: el nodo `flexiBlock` solo se registra cuando el campo declara bloques. Sin
   * bloques, un `flexiBlock` en un documento guardado se descarta al reabrir, igual
   * que cualquier otro nodo fuera del schema (R2.4).
   */
  const blockExtension = $derived(
    blocks.length > 0 ? createBlockExtension(blocks, mode, adminContext, path) : null,
  );

  /** Drawer de inserción de bloques, con los mismos grupos que `BlockEditor`. */
  let drawerOpen = $state(false);

  const fmt = {
    stringify: (v: unknown) => String(v ?? ''),
    resolveDefault: (v: unknown) => String(v ?? ''),
  };

  /**
   * Attrs iniciales de un bloque recién insertado: el shape de una fila de
   * `blocks` sin `_key` (el bloque vive en los attrs del nodo, no en una fila).
   */
  function blankBlock(block: FormBlocksMeta) {
    const attrs: Record<string, unknown> = { blockType: block.slug };
    if (!block.disableBlockName) attrs.blockName = '';
    for (const nested of effectiveFields(block.fields)) {
      attrs[nested.name] = formatDraftValue(nested, undefined, mode, fmt, false);
    }
    return attrs;
  }

  function insertBlock(slug: string) {
    if (!editorState.editor) return;
    const block = blocks.find((b) => b.slug === slug);
    if (!block) return;
    editorState.editor
      .chain()
      .focus()
      .insertContent({ type: 'flexiBlock', attrs: blankBlock(block) })
      .run();
    drawerOpen = false;
  }

  let editorState = $state({editor: null})

  /**
   * Compat con el nombre original del nodo embebido: documentos guardados con
   * `type: 'block'` (escrito antes del rename a `flexiBlock`, R2.4) se renombran
   * al montar, para que un doc viejo no pierda sus bloques al reabrir. El editor
   * solo produce `flexiBlock`, así que esto solo afecta a la lectura inicial.
   */
  function normalizeLegacyBlocks(node) {
    if (Array.isArray(node)) return node.map(normalizeLegacyBlocks);
    if (!node || typeof node !== 'object') return node;
    const next = { ...node };
    if (next.type === 'block') next.type = 'flexiBlock';
    if (Array.isArray(next.content)) next.content = next.content.map(normalizeLegacyBlocks);
    return next;
  }

  /**
   * `RichTextDoc` declara la forma mínima del JSON de ProseMirror (`content` sin
   * tipar), así que Tiptap no la reconoce como su `JSONContent`. El solape es
   * correcto —el documento viene de `getJSON()` o es `null`—, pero el compilador no
   * puede saberlo. Sin valor, `''` es lo que deja a Tiptap crear el `paragraph` vacío.
   */
  function toContent(doc) {
    return doc ? normalizeLegacyBlocks(doc) : '';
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
          ...(blockExtension ? [blockExtension] : []),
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

    {#if blocks.length > 0}
      <div class="rte-blocks-footer">
        <button
          type="button"
          class="rte-add-block"
          disabled={!editable}
          onclick={() => (drawerOpen = !drawerOpen)}
        >
          + {t('fields.insertBlock')}
        </button>
        {#if drawerOpen}
          <div class="rte-block-drawer">
            {#each blocks as block (block.slug)}
              <button
                type="button"
                class="rte-block-item"
                onclick={() => insertBlock(block.slug)}
              >{blockLabel(block)}</button>
            {/each}
          </div>
        {/if}
      </div>
    {/if}
  {/if}


</div>

<style>
  .rte {
      position: relative;
  }

  .rte-blocks-footer {
      display: flex;
      align-items: flex-start;
      flex-direction: column;
      gap: var(--admin-space-2, 0.5rem);
      padding: var(--admin-space-2, 0.5rem);
  }

  .rte-add-block {
      padding: var(--admin-space-2, 0.5rem) var(--admin-space-3, 0.75rem);
      border: none;
      border-radius: var(--admin-radius-sm, 4px);
      background: var(--admin-accent);
      color: var(--admin-accent-fg);
      font-weight: 600;
      cursor: pointer;
  }

  .rte-add-block:disabled {
      opacity: 0.5;
      cursor: not-allowed;
  }

  .rte-block-drawer {
      display: grid;
      gap: var(--admin-space-1, 0.25rem);
      background: var(--admin-bg);
      border: 1px solid var(--admin-border);
      border-radius: var(--admin-radius-sm, 4px);
      padding: var(--admin-space-2, 0.5rem);
      min-width: 14rem;
      box-shadow: 0 4px 12px rgb(0 0 0 / 0.15);
  }

  .rte-block-item {
      border: 1px solid var(--admin-border);
      border-radius: var(--admin-radius-sm, 4px);
      background: var(--admin-bg);
      color: var(--admin-fg);
      padding: var(--admin-space-2, 0.5rem);
      text-align: start;
      cursor: pointer;
  }

  .rte-block-item:hover {
      border-color: var(--admin-accent);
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
