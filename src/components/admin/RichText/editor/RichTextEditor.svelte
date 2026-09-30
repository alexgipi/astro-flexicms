<script>
  import "./styles.css";
  import { onMount, onDestroy } from 'svelte';
  import { EditorContent, createEditor, EditorToolbar, DragHandle } from '@flexicms/richtext';
  import StarterKit from '@tiptap/starter-kit';
  import Placeholder from '@tiptap/extension-placeholder';
  import BubbleMenu from '@tiptap/extension-bubble-menu';
  // import DragHandle from '@tiptap/extension-drag-handle';

  import { SvelteCounterExtension, SvelteEditableExtension } from './components/SvelteExtension';
  import { H1, H2, H3, H4, H5, H6 } from "./extensions/Headings";

  let bubbleMenu = $state()

  let { toolbar = 'default', customExtensions = [] } = $props();

  let editorState = $state({editor: null})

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
          BubbleMenu.configure({
            element: bubbleMenu,
          }),
//           DragHandle.configure({
//             render() {
//               const element = document.createElement('div')
//               element.style.cursor = 'grab'
//               element.style.position = 'absolute'
//               element.style.visibility = 'hidden'
//               element.classList.add('drag-handle')
//               element.textContent = '⋮⋮'
//
//               return element
//             },
//           }),
          ...extensions,
          ...customExtensions
        ],
        content: `
          <p>This is still the text editor you're used to, but enriched with node views.</p>
          <svelte-counter-component count="0"></svelte-counter-component>
          <p>This is an editable component</p>
          <svelte-editable-component>This is editable</svelte-editable-component>
          <p>Did you see that? That's a Svelte component. We are really living in the future.</p>
        `,
        editorProps: {
          attributes: {
            class: 'flexitext',
          },
        },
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

    <div bind:this={bubbleMenu} class="bubble-menu" style="visibility: hidden;position: absolute;top: 0;left: 0;">
      Hola
    </div>

    <pre>
        {JSON.stringify(editorState.editor.getJSON(), null, 2)}
    </pre>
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
</style>
