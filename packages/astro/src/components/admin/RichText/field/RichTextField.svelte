<script lang="ts">
	import { isEmptyDoc, isRichTextDoc, type RichTextDoc, type RichTextEditorConfig } from '@flexicms/richtext/server';
	import type { FormBlocksMeta, FormFieldMeta } from '@flexicms/core/admin/form-meta';
	import { getAdminLocale } from '../../../../svelte-locale.svelte';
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
		/** R5.7–R5.10: config del editor propagada desde FormFieldMeta.editor. */
		editor?: RichTextEditorConfig;
		/** field-ai: descriptor saneado de acciones IA del campo. */
		ai?: FormFieldMeta['ai'];
		/** Errores por path del formulario (incluye `<path>.block.<n>.<campo>`). */
		errors?: Record<string, string>;
		/** Errores originados por validación de submit/servidor (asociados al toast). */
		submittedErrors?: Record<string, string>;
		/** Bloques existentes colapsados al cargar (admin.initBlocksCollapsed). */
		initBlocksCollapsed?: boolean;
		/** Bloques nuevos colapsados al insertar (admin.insertBlocksCollapsed). */
		insertBlocksCollapsed?: boolean;
		/** Campo localizado: el puente del editor se direcciona por path + locale. */
		localized?: boolean;
		/** Locale de contenido activo (si hay localization). */
		locale?: string;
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
		editor = undefined,
		ai = undefined,
		errors = {},
		submittedErrors = {},
		initBlocksCollapsed = false,
		insertBlocksCollapsed = false,
		localized = false,
		locale = undefined,
		mode = 'edit',
		oninput = undefined,
	}: Props = $props();

	const adminLocale = getAdminLocale();
	const activeLocale = $derived(locale ?? adminLocale?.locale.activeLocale ?? undefined);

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
		{errors}
		{submittedErrors}
		{ai}
		features={editor?.features}
		toolbar={editor?.toolbar}
		bubbleMenu={editor?.bubbleMenu}
		icons={editor?.icons}
		insertMenu={editor?.insertMenu}
		{initBlocksCollapsed}
		{insertBlocksCollapsed}
		{localized}
		locale={activeLocale}
		{mode}
		onupdate={handleUpdate}
	/>
</div>

<style>
	.rtf {
		position: relative;
		display: grid;
		background: var(--admin-bg);
		color: var(--admin-fg);
	}

	.rtf[aria-disabled='true'] {
		opacity: 0.6;
		cursor: not-allowed;
	}
</style>
