<script lang="ts">
	import type { HTMLInputAttributes } from 'svelte/elements';
	import { getTranslation } from '../../svelte-i18n.svelte';
	const { t } = getTranslation();
	interface Props {
		id: string;
		value: string;
		placeholder?: string;
		disabled?: boolean;
		required?: boolean;
		maxLength?: number;
		autoComplete?: HTMLInputAttributes['autocomplete'];
		autogenActive?: boolean;
		hasAutogen?: boolean;
		oninput: (value: string) => void;
		onAutogenToggle?: (checked: boolean) => void;
		onRegenerate?: () => void;
	}
	let {
		id,
		value,
		placeholder = '',
		disabled = false,
		required = false,
		maxLength = undefined,
		autoComplete = undefined,
		autogenActive = true,
		hasAutogen = true,
		oninput,
		onAutogenToggle,
		onRegenerate,
	}: Props = $props();

	const locked = $derived(hasAutogen && !autogenActive);
</script>

<div class="slug-control">
	<div class="slug-input-wrapper" class:slug-readonly={locked} class:slug-disabled={disabled}>
		<input
			type="text"
			{id}
			class="slug-input"
			value={value}
			{placeholder}
			{required}
			maxlength={maxLength}
			autocomplete={autoComplete}
			{disabled}
			readonly={locked}
			oninput={(e) => oninput((e.currentTarget as HTMLInputElement).value)}
		/>
		{#if hasAutogen}
			{#if locked}
				<button
					type="button"
					class="slug-action-btn"
					title={t('fields.unlock')}
					{disabled}
					onclick={() => onAutogenToggle?.(true)}
				>
					<span>{t('fields.unlock')}</span>
				</button>
			{:else}
				{#if onRegenerate}
					<button
						type="button"
						class="slug-action-btn"
						title={t('fields.generate')}
						{disabled}
						onclick={onRegenerate}
					>
						<span>{t('fields.generate')}</span>
					</button>
				{/if}
				<button
					type="button"
					class="slug-action-btn"
					title={t('fields.lock')}
					{disabled}
					onclick={() => onAutogenToggle?.(false)}
				>
					<span>{t('fields.lock')}</span>
				</button>
			{/if}
		{/if}
	</div>
</div>

<style>
	.slug-control {
		display: flex;
		flex-direction: column;
		gap: 6px;
		width: 100%;
	}

	/* La caja es el wrapper: los botones quedan visualmente dentro del input. */
	.slug-input-wrapper {
		display: flex;
		align-items: center;
		gap: 8px;
		width: 100%;
		height: 40px;
		padding: 0 12px;
		background: var(--theme-input-bg);
		border: 1px solid var(--theme-elevation-150);
		border-radius: 3px;
		box-shadow: 0 2px 2px -1px #0000001a;
		transition-property: border, box-shadow, background-color;
		transition-duration: .1s, .1s, .5s;
		transition-timing-function: cubic-bezier(0, .2, .2, 1);
	}

	.slug-input-wrapper:hover:not(.slug-readonly):not(.slug-disabled) {
		border-color: var(--theme-elevation-250);
		box-shadow: 0 2px 2px -1px #0003;
	}

	.slug-input-wrapper:focus-within {
		border-color: var(--theme-elevation-400);
	}

	.slug-input-wrapper.slug-readonly,
	.slug-input-wrapper.slug-disabled {
		background: var(--theme-elevation-50);
	}

	/* Solo se atenúa el valor: los botones conservan su color y opacidad. */
	.slug-input-wrapper.slug-readonly .slug-input,
	.slug-input-wrapper.slug-disabled .slug-input {
		color: var(--theme-elevation-500);
		cursor: not-allowed;
	}

	.slug-input {
		flex: 1;
		min-width: 0;
		height: 100%;
		padding: 0;
		background: transparent;
		border: 0;
		outline: none;
		color: var(--theme-elevation-800);
		font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace;
		font-size: 13px;
		line-height: 20px;
	}

	.slug-action-btn {
		padding: 0;
		border: 0;
		background: none;
		color: var(--admin-accent);
		font-size: 13px;
		cursor: pointer;
		white-space: nowrap;
	}

	.slug-action-btn:hover:not(:disabled) {
		text-decoration: underline;
	}

	.slug-action-btn:focus-visible {
		outline: 2px solid var(--admin-accent);
		outline-offset: 2px;
	}

	.slug-action-btn:disabled {
		opacity: .5;
		cursor: not-allowed;
	}
</style>
