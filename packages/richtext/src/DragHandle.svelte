<script>
  import { DragHandlePlugin, dragHandlePluginDefaultKey } from '@tiptap/extension-drag-handle';

  let {
    editor,
    class: className = 'drag-handle',
    pluginKey = dragHandlePluginDefaultKey,
    computePositionConfig = {},
    onNodeChange,
    onElementDragStart,
    onElementDragEnd,
    children
  } = $props();

  let element = $state();

  $effect(() => {
    if (!element || !editor || editor.isDestroyed) return;

    const handle = DragHandlePlugin({
      editor,
      element,
      pluginKey,
      computePositionConfig: {
        placement: 'left-start',
        strategy: 'absolute',
        ...computePositionConfig
      },
      onNodeChange,
      onElementDragStart,
      onElementDragEnd
    });

    // Según la versión, devuelve { plugin, unbind } o directamente el plugin
    editor.registerPlugin(handle.plugin ?? handle);

    return () => {
      handle.unbind?.();
      if (!editor.isDestroyed) editor.unregisterPlugin(pluginKey);
    };
  });

  // Aquí va la acción del click (abrir menú, seleccionar bloque, etc.)
  function onHandleClick() {
    alert('Drag handle clicked');
  }

  function handlePointerUp(e) {
    e.stopPropagation();
    e.preventDefault();
    onHandleClick();
  }
</script>

<div
  bind:this={element}
  class={className}
  style="visibility: hidden; position: absolute;"
>
  <div class="drag-handle-inner" role="presentation" onpointerup={handlePointerUp}>
    {#if children}
      {@render children()}
    {:else}
      ⋮⋮
    {/if}
  </div>
</div>


<style>
  .drag-handle-inner {
    cursor: grab;
    user-select: none;
  }
</style>
