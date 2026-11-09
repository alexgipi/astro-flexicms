<script lang="ts">
	import { getTranslation } from '../../svelte-i18n.svelte';
	import { resolveConfiguredLabel } from '@flexicms/core/flexi/labels';
	import type { ConfiguredLabel } from '@flexicms/core/flexi/types';
	const translation = getTranslation();
	const { t } = translation;
	interface Props {
		label: ConfiguredLabel;
		required?: boolean;
		readOnlyHint?: boolean;
		uniqueHint?: boolean;
		description?: ConfiguredLabel;
		error?: string;
		/** Layout del control en la misma línea que el label (checkbox). */
		inline?: boolean;
		/** `for` del `<label>`: id del control al que enfocar. */
		htmlFor?: string;
		/** Oculta el label exterior (el editor anidado lo pinta, p.ej. `array`/`group`). */
		hideLabel?: boolean;
	}
	let {
		label,
		required = false,
		readOnlyHint = false,
		uniqueHint = false,
		description,
		error,
		inline = false,
		htmlFor = undefined,
		hideLabel = false,
	}: Props = $props();
	const visibleLabel = $derived(resolveConfiguredLabel(label, translation.i18n.language, translation.i18n.fallbackLanguage, ''));
	const visibleDescription = $derived(description ? resolveConfiguredLabel(description, translation.i18n.language, translation.i18n.fallbackLanguage, '') : '');
</script>

<div class="fw">
	{#if inline}
		<div class="fw-row">
			<slot />
			{#if !hideLabel}
				<label class="fw-label" for={htmlFor}>
					{visibleLabel}
					{#if required}<span class="fw-required">*</span>{/if}
					{#if readOnlyHint}<span class="fw-hint">{t('fields.readOnly')}</span>{/if}
				</label>
			{/if}
		</div>
	{:else}
		{#if !hideLabel}
			<label class="fw-label" for={htmlFor}>
				{visibleLabel}
				{#if required}<span class="fw-required">*</span>{/if}
				{#if readOnlyHint}<span class="fw-hint">{t('fields.readOnly')}</span>{/if}
			</label>
		{/if}
	{/if}
	{#if visibleDescription}<span class="fw-description">{visibleDescription}</span>{/if}
	{#if !inline}<slot />{/if}
	{#if error}<span class="fw-error">{error}</span>{/if}
	{#if uniqueHint}<span class="fw-hint">{t('fields.unique')}</span>{/if}
</div>

<style>
	.fw {
		display: grid;
		gap: 5px;
	}

	.fw-row {
		display: flex;
		align-items: center;
		gap: var(--admin-space-2);
	}

	.fw-label {
		display: flex;
		align-items: center;
		gap: 5px;
		font-size: 13px;
		line-height: 20px;
	}

	.fw-required {
		color: #cf222e;
	}

	.fw-hint {
		font-weight: 400;
		font-size: 0.8rem;
		color: var(--admin-fg-muted);
	}

	.fw-description {
		font-size: 0.8rem;
		color: var(--admin-fg-muted);
	}

	.fw-error {
		font-size: 0.85rem;
		color: #cf222e;
	}
</style>
