<script lang="ts">
  import type { NodeViewProps } from '@tiptap/core';
  import { NodeViewWrapper } from '@flexicms/richtext';

  const { node, updateAttributes, selected }: NodeViewProps = $props();

  const wrapperClass = $derived(selected ? 'svelte-counter svelte-counter--selected' : 'svelte-counter');

  const handleClick = (): void => {
    updateAttributes({ count: node.attrs.count + 1 });
  };
</script>

<NodeViewWrapper
  id="svelte-component"
  data-selected={selected}
  class={wrapperClass}
  data-drag-handle=""
>
  <span class="svelte-counter-label">Svelte Component</span>

  <div class="svelte-counter-body">
    <button
      id="counter-button"
      class="svelte-counter-button"
      onclick={handleClick}
      type="button"
    >
      This button has been clicked {node.attrs.count} times.
    </button>
  </div>
</NodeViewWrapper>

<style>
  :global(.svelte-counter) {
    display: flex;
    flex-direction: column;
    margin: 1rem 0;
    padding: 0 1rem 1rem;
    border: 2px solid #000;
    border-radius: 0.375rem;
    background: rgb(253 224 71 / 0.9);
  }

  :global(.svelte-counter--selected) {
    border-color: #22c55e;
  }

  .svelte-counter-label {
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

  .svelte-counter-body {
    margin-top: 1rem;
  }

  .svelte-counter-button {
    padding: 0 0.25rem;
    border: 1px solid #000;
    border-radius: 0.125rem;
    background: #e5e7eb;
    font: inherit;
    cursor: pointer;
  }
</style>
