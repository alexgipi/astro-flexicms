<script lang="ts">
	import type { Snippet } from 'svelte';

	interface Props {
		collapsed: boolean;
		disabled?: boolean;
		sortable?: boolean;
		hasError?: boolean;
		toggleLabel: string;
		dragLabel: string;
		dragTitle: string;
		/** Atributos extra del handle de arrastre (p. ej. `data-drag-handle` en Tiptap). */
		dragHandleAttrs?: Record<string, string>;
		onToggle: () => void;
		header: Snippet;
		actions?: Snippet;
		children?: Snippet;
	}

	let {
		collapsed,
		disabled = false,
		sortable = true,
		hasError = false,
		toggleLabel,
		dragLabel,
		dragTitle,
		dragHandleAttrs = undefined,
		onToggle,
		header,
		actions = undefined,
		children = undefined,
	}: Props = $props();
</script>

<fieldset class={`fx-row${collapsed ? ' fx-row--collapsed' : ''}${hasError ? ' fx-row--error' : ''}`} disabled={disabled}>
	<div class="fx-head">
		<button
			type="button"
			class="fx-toggle"
			aria-label={toggleLabel}
			aria-expanded={!collapsed}
			onclick={onToggle}
		>
			<span>{toggleLabel}</span>
		</button>
		{#if sortable}
			<button
				type="button"
				class="fx-drag-handle"
				disabled={disabled}
				aria-label={dragLabel}
				title={dragTitle}
				{...(dragHandleAttrs ?? {})}
			>
				<svg viewBox="0 0 20 20" width="20" height="20" fill="currentColor" stroke="currentColor" stroke-width="1" stroke-linecap="square" aria-hidden="true">
					<path d="M7.99999 10.6667C8.36818 10.6667 8.66666 10.3682 8.66666 9.99999C8.66666 9.6318 8.36818 9.33332 7.99999 9.33332C7.63181 9.33332 7.33333 9.6318 7.33333 9.99999C7.33333 10.3682 7.63181 10.6667 7.99999 10.6667Z" />
					<path d="M7.99999 5.99999C8.36818 5.99999 8.66666 5.70151 8.66666 5.33332C8.66666 4.96513 8.36818 4.66666 7.99999 4.66666C7.63181 4.66666 7.33333 4.96513 7.33333 5.33332C7.33333 5.70151 7.63181 5.99999 7.99999 5.99999Z" />
					<path d="M7.99999 15.3333C8.36818 15.3333 8.66666 15.0348 8.66666 14.6667C8.66666 14.2985 8.36818 14 7.99999 14C7.63181 14 7.33333 14.2985 7.33333 14.6667C7.33333 15.0348 7.63181 15.3333 7.99999 15.3333Z" />
					<path d="M12 10.6667C12.3682 10.6667 12.6667 10.3682 12.6667 9.99999C12.6667 9.6318 12.3682 9.33332 12 9.33332C11.6318 9.33332 11.3333 9.6318 11.3333 9.99999C11.3333 10.3682 11.6318 10.6667 12 10.6667Z" />
					<path d="M12 5.99999C12.3682 5.99999 12.6667 5.70151 12.6667 5.33332C12.6667 4.96513 12.3682 4.66666 12 4.66666C11.6318 4.66666 11.3333 4.96513 11.3333 5.33332C11.3333 5.70151 11.6318 5.99999 12 5.99999Z" />
					<path d="M12 15.3333C12.3682 15.3333 12.6667 15.0348 12.6667 14.6667C12.6667 14.2985 12.3682 14 12 14C11.6318 14 11.3333 14.2985 11.3333 14.6667C11.3333 15.0348 11.6318 15.3333 12 15.3333Z" />
				</svg>
			</button>
		{/if}
		<div class="fx-header-wrap">
			{@render header()}
		</div>
		<div class="fx-actions">
			{@render actions?.()}
			<span class="fx-indicator" aria-hidden="true">
				<svg class:open={!collapsed} viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1" stroke-linecap="square">
					<path d="M14 8L10 12L6 8" />
				</svg>
			</span>
		</div>
	</div>
	{#if !collapsed}
		<div class="fx-body">
			{@render children?.()}
		</div>
	{/if}
</fieldset>

<style>
	.fx-row {
		display: block;
		position: relative;
		min-width: 0;
		margin: 0;
		padding: 0;
		border: 1px solid var(--theme-elevation-200, #d0d0d0);
		border-radius: 4px;
		background: transparent;
		color: var(--theme-elevation-800, #2f2f2f);
		font-family: var(--font-body, system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif);
		font-size: 13px;
		line-height: 20px;
	}

	.fx-head {
		position: relative;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 4px;
		width: 100%;
		height: 40px;
		padding: 8px;
		line-height: 24px;
		background: var(--theme-elevation-50, #f5f5f5);
		border-top-left-radius: 4px;
		border-top-right-radius: 4px;
	}

	.fx-row--collapsed .fx-head {
		border-bottom-left-radius: 4px;
		border-bottom-right-radius: 4px;
	}

	.fx-row:not(:disabled) .fx-head:hover {
		background: var(--theme-elevation-100, #ebebeb);
	}

	.fx-row--error {
		border-color: var(--theme-error-400);
	}

	.fx-row--error .fx-head {
		background: var(--theme-error-100);
		color: var(--theme-error-950);
	}

	.fx-row--error:not(:disabled) .fx-head:hover {
		background: var(--theme-error-150);
	}

	.fx-toggle {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		margin: 0;
		padding: 0;
		border: 0;
		border-radius: 4px 4px 0 0;
		background: none;
		color: transparent;
		font-family: inherit;
		font-size: 13px;
		font-weight: 400;
		line-height: 20px;
		text-align: left;
		cursor: pointer;
	}

	.fx-row--collapsed .fx-toggle {
		border-radius: 4px;
	}

	.fx-toggle:disabled {
		cursor: default;
	}

	.fx-toggle span {
		user-select: none;
	}

	.fx-drag-handle {
		position: relative;
		z-index: 1;
		display: flex;
		align-items: center;
		justify-content: center;
		flex: 0 0 auto;
		width: 24px;
		height: 24px;
		margin: 0;
		padding: 2px;
		border: 0;
		background: none;
		color: var(--theme-elevation-800, #2f2f2f);
		opacity: 0.5;
		cursor: grab;
		touch-action: none;
	}

	.fx-drag-handle:disabled {
		cursor: not-allowed;
	}

	.fx-drag-handle svg {
		display: block;
		width: 20px;
		height: 20px;
		pointer-events: none;
	}

	.fx-header-wrap {
		flex: 1 1 auto;
		min-width: 0;
		max-width: 100%;
		overflow: hidden;
		pointer-events: none;
	}

	.fx-actions {
		display: flex;
		align-items: center;
		gap: 4px;
		margin-inline-end: 4px;
		flex: 0 0 auto;
		pointer-events: none;
	}

	.fx-indicator {
		display: flex;
		align-items: center;
		justify-content: center;
		flex: 0 0 auto;
		width: 24px;
		height: 24px;
	}

	.fx-indicator svg {
		display: block;
		width: 20px;
		height: 20px;
	}

	.fx-indicator svg.open {
		transform: rotate(180deg);
	}

	.fx-body {
		display: flex;
		flex-direction: column;
		gap: var(--base, 20px);
		padding: var(--base, 20px);
		background: var(--theme-elevation-0, #fff);
		border-bottom-left-radius: 4px;
		border-bottom-right-radius: 4px;
	}
</style>
