<script lang="ts">
	import type { Editor } from '@tiptap/core';
	import type { Snippet } from 'svelte';

	import RichTextControls from './RichTextControls.svelte';
	import { resolveControlGroups, type Toolbar } from './toolbar';

	interface Props {
		editor: Editor;
		toolbar?: Toolbar;
		/** Labels i18n por ID de control; si falta, el label por defecto del paquete. */
		labels?: Record<string, string>;
		/** Overrides SVG por ID de control (editor.icons). */
		icons?: Record<string, string>;
		class?: string;
		/** Controles extra al final de la toolbar (p. ej. acciones de IA del campo). */
		children?: Snippet;
	}

	const {
		editor,
		toolbar = 'default',
		labels = undefined,
		icons = undefined,
		class: className = undefined,
		children,
	}: Props = $props();

	const groups = $derived(resolveControlGroups(toolbar));
</script>

<div class={['rte-editor-toolbar', className]}>
	{#if groups.length > 0}
		<RichTextControls {editor} {groups} {labels} {icons} variant="toolbar" />
	{/if}
	{#if children}
		{@render children()}
	{/if}
</div>

<style>
	.rte-editor-toolbar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--admin-space-1, 0.25rem);
		padding: var(--admin-space-2, 0.5rem);
		border: 1px solid var(--admin-border, #ebebeb);
		border-radius: var(--admin-radius-sm, 4px);
		background: var(--admin-bg, #fff);
	}
</style>
