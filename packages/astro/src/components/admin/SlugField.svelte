<script lang="ts">
	import { getTranslation } from '../../svelte-i18n.svelte';
	const { t } = getTranslation();
	interface Props {
		id: string;
		value: string;
		placeholder?: string;
		disabled?: boolean;
		required?: boolean;
		maxLength?: number;
		autoComplete?: string;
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
	<div class="slug-input-wrapper">
		<input
			type="text"
			{id}
			class="slug-input"
			class:slug-readonly={locked}
			value={value}
			{placeholder}
			{required}
			{maxLength}
			{autoComplete}
			{disabled}
			readonly={locked}
			oninput={(e) => oninput((e.currentTarget as HTMLInputElement).value)}
		/>
		{#if hasAutogen}
			{#if locked}
				<button
					type="button"
					class="slug-lock-btn"
					title={t('fields.unlock')}
					{disabled}
					onclick={() => onAutogenToggle?.(true)}
				>
					<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
						<rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect>
						<path d="M7 11V7a5 5 0 0 1 9.9-1"></path>
					</svg>
					<span>{t('fields.unlock')}</span>
				</button>
			{:else}
				{#if onRegenerate}
					<button
						type="button"
						class="slug-regen-btn"
						title={t('fields.regenerate')}
						{disabled}
						onclick={onRegenerate}
					>
						<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
							<path d="M21.5 2v6h-6M21.34 15.57a10 10 0 1 1-.57-8.38l5.67-5.67"/>
						</svg>
						<span>{t('fields.regenerate')}</span>
					</button>
				{/if}
				<button
					type="button"
					class="slug-lock-btn"
					title={t('fields.lock')}
					{disabled}
					onclick={() => onAutogenToggle?.(false)}
				>
					<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
						<rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect>
						<path d="M7 11V7a5 5 0 0 1 10 0v4"></path>
					</svg>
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
	.slug-input-wrapper {
		display: flex;
		align-items: center;
		gap: 8px;
		width: 100%;
	}
	.slug-input {
		flex: 1;
		font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace;
		font-size: 0.875rem;
		padding: 7px 10px;
		background: #ffffff;
		border: 1px solid #d1d5db;
		border-radius: 6px;
		color: #111827;
		transition: border-color 0.15s ease, box-shadow 0.15s ease;
	}
	.slug-input:focus {
		outline: none;
		border-color: #3b82f6;
		box-shadow: 0 0 0 2px rgba(59, 130, 246, 0.2);
	}
	.slug-input.slug-readonly {
		background: #f3f4f6;
		color: #6b7280;
		cursor: not-allowed;
	}
	.slug-regen-btn, .slug-lock-btn {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		padding: 7px 12px;
		font-size: 0.8125rem;
		font-weight: 500;
		color: #374151;
		background: #ffffff;
		border: 1px solid #d1d5db;
		border-radius: 6px;
		cursor: pointer;
		white-space: nowrap;
		transition: all 0.15s ease;
	}
	.slug-regen-btn:hover:not(:disabled), .slug-lock-btn:hover:not(:disabled) {
		background: #f9fafb;
		border-color: #9ca3af;
		color: #111827;
	}
	.slug-regen-btn:disabled, .slug-lock-btn:disabled {
		opacity: 0.5;
		cursor: not-allowed;
	}
</style>