<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import type { ComponentInputProps } from './types';

  type Props = ComponentInputProps<{}>;

  const { editor, children, class: className }: Props = $props();
  let element: HTMLElement;

  /**
   * El elemento vivo del editor, o `null`.
   *
   * `EditorOptions.element` no siempre es un nodo: también admite un objeto `mount`
   * y una función, y en esos casos no hay nada que trasplantar. Sin este filtro el
   * acceso a `childNodes` no compila y, en runtime, se leería de algo que no lo tiene.
   */
  const currentElement = () => {
    const destino = editor?.options.element;

    return destino instanceof Element ? destino : null;
  };

  const init = async () => {

    if (!element) {
      return;
    }

    const origen = currentElement();

    if (!origen) {
      return;
    }

    if (editor.contentElement) {
      return;
    }

    // eslint-disable-next-line svelte/no-dom-manipulating
    element.append(...Array.from(origen.childNodes));
    editor.setOptions({ element });

    editor.contentElement = element;
  };

  onMount(init);

  onDestroy(() => {
    if (!editor) {
      return;
    }

    editor.contentElement = null;

    const origen = currentElement();

    if (!origen?.firstChild) {
      return;
    }

    const newElement = document.createElement('div');
    newElement.append(...Array.from(origen.childNodes));

    editor.setOptions({
      element: newElement,
    });
  });
</script>

<div bind:this={element} class={className}></div>

{#if children}
  {@render children()}
{/if}
