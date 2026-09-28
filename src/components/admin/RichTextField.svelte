<script lang="ts">
	import { docToPlainText, isRichTextDoc, type RichTextDoc } from '@flexicms/richtext/server';
    import RichTextEditor from '../../../packages/richtext/src/RichTextEditor.svelte';

	interface Props {
		value?: unknown;
		disabled?: boolean;
		id?: string;
		oninput?: (raw: unknown) => void;
	}

	let {
		value = null,
		disabled = false,
		id = undefined,
		oninput = undefined,
	}: Props = $props();

	const doc = $derived(isRichTextDoc(value) ? (value as RichTextDoc) : null);
	const isEmpty = $derived(doc === null || docToPlainText(doc) === '');

	const PLACEHOLDER = 'Escribe aquí…';
</script>

<div class="rtf" aria-disabled={disabled}>
	<!-- {#if isEmpty}
		<p class="rtf-placeholder" aria-hidden="true">{PLACEHOLDER}</p>
	{/if} -->

	<!-- <pre>
	     {JSON.stringify(doc, null, 2)}
	</pre> -->
	<RichTextEditor></RichTextEditor>
</div>

<style>
	.rtf {
		position: relative;
		display: grid;
		padding: var(--admin-space-2);
		border: 1px solid var(--admin-border);
		border-radius: var(--admin-radius-sm);
		background: var(--admin-bg);
		color: var(--admin-fg);
	}

	.rtf:focus-within {
		border-color: var(--admin-accent);
	}

	.rtf[aria-disabled='true'] {
		opacity: 0.6;
		cursor: not-allowed;
	}

	/* El placeholder se retira al enfocar, en lugar de depender de `:empty` sobre un editor que el navegador repinta. */
	.rtf-placeholder {
		position: absolute;
		top: var(--admin-space-2);
		left: var(--admin-space-2);
		margin: 0;
		color: var(--admin-fg-muted);
		font-size: 0.9rem;
		pointer-events: none;
	}

	.rtf:focus-within .rtf-placeholder {
		display: none;
	}
</style>
