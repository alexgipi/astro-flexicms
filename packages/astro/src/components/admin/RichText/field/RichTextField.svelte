<script lang="ts">
	import { isEmptyDoc, isRichTextDoc, type RichTextDoc } from '@flexicms/richtext/server';
	import type { FormBlocksMeta } from '@flexicms/core/admin/form-meta';
	import RichTextEditor from '../editor/RichTextEditor.svelte';

	interface Props {
		value?: unknown;
		disabled?: boolean;
		id?: string;
		placeholder?: string;
		/** Path del campo en el documento (los bloques derivan su path de aquí). */
		path?: string;
		/** R6: bloques embebibles del campo (meta serializada del `blocks`). */
		blocks?: FormBlocksMeta[];
		mode?: 'create' | 'edit';
		oninput?: (raw: unknown) => void;
	}

	let {
		value = null,
		disabled = false,
		id = undefined,
		placeholder = undefined,
		path = '',
		blocks = [],
		mode = 'edit',
		oninput = undefined,
	}: Props = $props();

	const doc = $derived(isRichTextDoc(value) ? (value as RichTextDoc) : null);
	const isEmpty = $derived(isEmptyDoc(doc));

	/**
	 * Normaliza el doc que sale del editor a lo que se guarda.
	 *
	 * Un editor recién montado devuelve `{ type: 'doc', content: [{ type: 'paragraph' }] }`,
	 * que no es lo mismo que "no hay valor": por eso un doc vacío se emite como `null`
	 * y así `required` puede distinguirlo de un documento presente pero sin contenido.
	 * `docToPlainText` no sirve para esto (degrada a texto y no ve nodos sin texto).
	 */
	function handleUpdate(raw: RichTextDoc) {
		const next = isRichTextDoc(raw) ? raw : null;
		oninput?.(isEmptyDoc(next) ? null : next);
	}
</script>

<div class="rtf" aria-disabled={disabled} data-empty={isEmpty}>
	<RichTextEditor
		value={doc}
		editable={!disabled}
		{id}
		{placeholder}
		{path}
		{blocks}
		{mode}
		onupdate={handleUpdate}
	/>
</div>

<style>
	.rtf {
		position: relative;
		display: grid;
		/*padding: var(--admin-space-2);*/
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
</style>
