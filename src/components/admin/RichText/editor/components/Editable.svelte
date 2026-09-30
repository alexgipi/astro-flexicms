<script lang="ts">
  import { NodeViewWrapper, NodeViewContent } from '@flexicms/richtext';
  import type { NodeViewProps } from '@tiptap/core';

  const { selected = false }: NodeViewProps = $props();

  const wrapperClass = $derived(selected ? 'svelte-editable svelte-editable--selected' : 'svelte-editable');
</script>

<NodeViewWrapper
  id="svelte-component"
  data-selected={selected}
  class={wrapperClass}
  data-drag-handle=""
>
  <span
    class="svelte-editable-label"
    contenteditable="false">Svelte Editable Component</span
  >

  <NodeViewContent class="svelte-editable-content" id="editable-component" />
</NodeViewWrapper>

<style>
  :global(.svelte-editable) {
    display: flex;
    flex-direction: column;
    margin: 1rem 0;
    padding: 0 1rem 1rem;
    border: 2px solid #000;
    border-radius: 0.375rem;
    background: rgb(253 224 71 / 0.9);
  }

  :global(.svelte-editable--selected) {
    border-color: #22c55e;
  }

  .svelte-editable-label {
    width: max-content;
    padding: 0.25rem 0.75rem;
    border-radius: 0 0 0.375rem 0.375rem;
    background: #000;
    color: #fff;
    font-size: 0.6rem;
    font-weight: 700;
    text-transform: uppercase;
    cursor: default;
  }

  :global(.svelte-editable-content) {
    margin-top: 1rem;
    padding: 0.5rem;
    border: 2px dashed rgb(24 24 27 / 0.2);
    border-radius: 0.375rem;
  }
</style>
