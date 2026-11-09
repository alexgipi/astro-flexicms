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
</script>

<div class="slug-control">
	<div class="slug-input-wrapper">
		<input
			type="text"
			{id}
			class="slug-input"
			class:slug-readonly={hasAutogen && autogenActive}
			value={value}
			{placeholder}
			{required}
			{maxLength}
			{autoComplete}
			disabled={disabled}
			readonly={hasAutogen && autogenActive}
			oninput={(e) => oninput((e.currentTarget as HTMLInputElement).value)}
		/>
		{#if onRegenerate}
			<button
				type="button"
				class="slug-regen-btn"
				title={t('fields.regenerate')}
				disabled={disabled}
				onclick={onRegenerate}
			>
				<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
					<path d="M21.5 2v6h-6M21.34 15.57a10 10 0 1 1-.57-8.38l5.67-5.67"/>
				</svg>
				<span>{t('fields.regenerate')}</span>
			</button>
		{/if}
	</div>
	{#if hasAutogen}
		<div class="slug-autogen">
			<label class="slug-autogen-label">
				<input
					type="checkbox"
					checked={autogenActive}
					disabled={disabled}
					onchange={(e) => onAutogenToggle?.((e.currentTarget as HTMLInputElement).checked)}
				/>
				<span>{t('fields.autogenerateFromSource')}</span>
			</label>
		</div>
	{/if}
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

	.slug-regen-btn {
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

	.slug-regen-btn:hover:not(:disabled) {
		background: #f9fafb;
		border-color: #9ca3af;
		color: #111827;
	}

	.slug-regen-btn:disabled {
		opacity: 0.5;
		cursor: not-allowed;
	}

	.slug-autogen {
		display: flex;
		align-items: center;
	}

	.slug-autogen-label {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		font-size: 0.8125rem;
		color: #6b7280;
		cursor: pointer;
		user-select: none;
	}

	.slug-autogen-label input[type="checkbox"] {
		accent-color: #2563eb;
		cursor: pointer;
	}
</style>
