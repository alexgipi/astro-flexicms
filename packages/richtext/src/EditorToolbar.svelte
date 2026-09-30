<script lang="ts">
	import type { Editor } from '@tiptap/core';

	import { hasCommand, resolveToolbar, runCommand, type Toolbar, type ToolbarItem } from './toolbar';

	interface Props {
		editor: Editor;
		toolbar?: Toolbar;
		class?: string;
	}

	const { editor, toolbar = 'default', class: className = undefined }: Props = $props();

	/**
	 * El estado de Tiptap no es reactivo para Svelte: `isActive` e `isAvailable`
	 * devuelven un booleano, no una dependencia que Svelte pueda observar, y la
	 * identidad del `editor` no cambia entre transacciones. Sin este contador, que
	 * solo existe para que el `$derived` de abajo lo lea, los botones se pintarían
	 * una vez y no se moverían al cambiar la selección.
	 */
	let revision = $state(0);

	$effect(() => {
		const alTransaccionar = () => {
			revision += 1;
		};

		editor.on('transaction', alTransaccionar);

		return () => {
			editor.off('transaction', alTransaccionar);
		};
	});

	/** Los items cuyo comando no trae el schema no se pintan; los separadores siempre. */
	const items = $derived(
		resolveToolbar(toolbar).filter(
			(item) => item.kind === 'separator' || hasCommand(editor, item.command)
		)
	);

	interface Button {
		item: ToolbarItem;
		active: boolean;
		available: boolean;
	}

	const buttons = $derived.by<Button[]>(() => {
		void revision;

		return items.map((item) => ({
			item,
			active: item.isActive ? item.isActive(editor) : editor.isActive(item.id),
			available: item.isAvailable ? item.isAvailable(editor) : true,
		}));
	});
</script>

<div class={['rte-editor-toolbar', className]} role="toolbar" aria-label="Formato">
	{#each buttons as button (button.item.id)}
		{#if button.item.kind === 'separator'}
			<span class="rte-editor-toolbar-separator" role="separator" aria-orientation="vertical"></span>
		{:else}
			<button
				type="button"
				class="rte-editor-toolbar-button"
				class:active={button.active}
				aria-pressed={button.active}
				disabled={!button.available}
				title={button.item.label}
				onclick={() => runCommand(editor, button.item.command, button.item.options)}
			>
				{button.item.label}
			</button>
		{/if}
	{/each}
</div>

<style>
	.rte-editor-toolbar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--admin-space-1, 0.25rem);
		padding: var(--admin-space-2, 0.5rem);
		border-bottom: 1px solid var(--admin-border, #d1d9e0);
	}

	.rte-editor-toolbar-button {
		padding: var(--admin-space-1, 0.25rem) var(--admin-space-2, 0.5rem);
		border: 1px solid transparent;
		border-radius: var(--admin-radius-sm, 4px);
		background: transparent;
		color: var(--admin-fg, #1f2328);
		font-family: inherit;
		font-size: 0.85rem;
		line-height: 1.4;
		cursor: pointer;
	}

	.rte-editor-toolbar-button:hover:not(:disabled) {
		border-color: var(--admin-border, #d1d9e0);
	}

	.rte-editor-toolbar-button.active {
		border-color: var(--admin-accent, #0969da);
		background: var(--admin-accent-subtle, #ddf4ff);
		color: var(--admin-accent, #0969da);
	}

	.rte-editor-toolbar-button:disabled {
		cursor: default;
		opacity: 0.4;
	}

	.rte-editor-toolbar-separator {
		width: 1px;
		align-self: stretch;
		margin-inline: var(--admin-space-1, 0.25rem);
		background: var(--admin-border, #d1d9e0);
	}
</style>
