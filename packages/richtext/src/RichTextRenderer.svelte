<script lang="ts">
	import type { RichTextDoc } from './doc';
	import { richTextToHtml, type RichTextRenderOptions } from './render';

	interface Props {
		value?: RichTextDoc | null;
		/** Etiqueta contenedora (por defecto `div`; p. ej. `article` en una vista pública). */
		as?: string;
		class?: string;
		/** HTML de confianza del desarrollador para nodos `flexiBlock`. */
		renderBlock?: RichTextRenderOptions['renderBlock'];
	}

	const { value = null, as: tag = 'div', class: className = undefined, renderBlock = undefined }: Props =
		$props();

	const html = $derived(richTextToHtml(value, { renderBlock }));
</script>

<svelte:element this={tag} class={className}>{@html html}</svelte:element>
