<script lang="ts">
	import ErrorPill from './ErrorPill.svelte';

	interface Props {
		/** Índice de la fila/bloque en la lista (0-based): se muestra como 01, 02… */
		index?: number;
		/** Mostrar el número ordinal (en un `flexiBlock` dentro de richText no aplica). */
		showNumber?: boolean;
		label: string;
		name?: string;
		placeholder?: string;
		disableName?: boolean;
		disabled?: boolean;
		errorCount?: number;
		onNameInput?: (value: string) => void;
	}

	let {
		index = 0,
		showNumber = true,
		label,
		name = '',
		placeholder = '',
		disableName = false,
		disabled = false,
		errorCount = 0,
		onNameInput = undefined,
	}: Props = $props();
</script>

<div class="be-block-header">
	{#if showNumber}
		<span class="be-block-number">{String(index + 1).padStart(2, '0')}</span>
	{/if}
	<span class="be-block-pill">{label}</span>
	{#if !disableName}
		<span class="be-section-title" data-value={name}>
			<input
				class="be-name"
				type="text"
				value={name}
				{placeholder}
				{disabled}
				oninput={(e) => onNameInput?.((e.currentTarget as HTMLInputElement).value)}
			/>
		</span>
	{/if}
	<ErrorPill count={errorCount} />
</div>

<style>
	.be-block-header {
		display: inline-flex;
		align-items: center;
		gap: 7.5px;
		width: 100%;
		max-width: 100%;
		height: 24px;
		overflow: hidden;
	}

	:global(.fx-row--error) .be-block-number,
	:global(.fx-row--error) .be-block-pill,
	:global(.fx-row--error) .be-name {
		color: var(--theme-error-950);
	}

	.be-block-number {
		flex-shrink: 0;
		font-size: 13px;
		line-height: 24px;
		color: var(--theme-elevation-800, #2f2f2f);
	}

	.be-block-pill {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		flex-shrink: 0;
		height: 24px;
		padding: 0 calc(var(--base, 20px) * 0.4);
		border-radius: 3px;
		background: var(--theme-elevation-0, #fff);
		color: var(--theme-elevation-800, #2f2f2f);
		font-size: 1rem;
		line-height: 24px;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.be-section-title {
		position: relative;
		z-index: 1;
		display: flex;
		height: 24px;
		min-width: calc(var(--base, 20px) * 4);
		max-width: 100%;
		overflow: hidden;
		pointer-events: all;
	}

	.be-section-title::after {
		content: attr(data-value) ' ';
		visibility: hidden;
		display: block;
		max-width: 100%;
		width: 100%;
		overflow: hidden;
		white-space: nowrap;
		text-overflow: ellipsis;
		font-family: var(--font-body, system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif);
		font-size: calc(var(--base, 20px) * 0.625);
		font-weight: 600;
		line-height: 24px;
		padding: 0;
	}

	.be-name {
		position: absolute;
		inset: 0;
		width: 100%;
		max-width: 100%;
		min-width: min-content;
		height: 24px;
		margin: 0;
		padding: 0;
		border: none;
		border-radius: 0;
		background-color: transparent;
		color: var(--theme-elevation-800, #2f2f2f);
		font-family: var(--font-body, system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif);
		font-size: calc(var(--base, 20px) * 0.625);
		font-weight: 600;
		line-height: 24px;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		resize: none;
		appearance: none;
	}

	.be-name::placeholder {
		color: var(--theme-elevation-450);
		opacity: 1;
	}

	.be-name:hover {
		box-shadow: inset 0 -2px 0 -1px var(--theme-elevation-150, #ddd);
	}

	.be-name:hover,
	.be-name:focus {
		outline: 0;
	}

	.be-name:focus {
		box-shadow: none;
	}
</style>
