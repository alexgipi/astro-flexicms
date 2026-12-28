<script lang="ts">
	import { getTranslation } from '../../svelte-i18n.svelte';
	import { getAdminLocale } from '../../svelte-locale.svelte';
	import { resolveConfiguredLabel } from '@flexicms/core/flexi/labels';
	import type { ConfiguredLabel } from '@flexicms/core/flexi/types';
	import type { FormFieldMeta } from '@flexicms/core/admin/form-meta';
	import { importMap } from '@flexicms/import-map';
	import type { Snippet } from 'svelte';
	import FieldAiActions from './FieldAI/FieldAiActions.svelte';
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
		/** Campo `localized: true` (localization/spec R8.6): pinta el locale activo en el label. */
		localized?: boolean;
		/** Slots de campo resueltos en el import map (field-components R9–R11). */
		components?: { Label?: string; Error?: string; Description?: string };
		/** Contenido del campo (input estándar); Svelte 5 usa snippets en lugar de `<slot>`. */
		children?: Snippet;
		/** Contexto del campo para los componentes custom de label/error/description. */
		field?: FormFieldMeta;
		path?: string;
		value?: unknown;
		data?: Record<string, unknown>;
		sibling?: Record<string, unknown>;
		mode?: string;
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
		localized = false,
		children = undefined,
		components = undefined,
		field = undefined,
		path = undefined,
		value = undefined,
		data = undefined,
		sibling = undefined,
		mode = undefined,
	}: Props = $props();
	const adminLocale = getAdminLocale();
	const visibleLabel = $derived(resolveConfiguredLabel(label, translation.i18n.language, translation.i18n.fallbackLanguage, ''));
	const visibleDescription = $derived(description ? resolveConfiguredLabel(description, translation.i18n.language, translation.i18n.fallbackLanguage, '') : '');
	/** Opción A: estos slots solo se resuelven en la rama estándar (sin `Field` custom). */
	const CustomLabel = $derived(components?.Label ? (importMap as Record<string, any>)[components.Label] : undefined);
	const CustomError = $derived(components?.Error ? (importMap as Record<string, any>)[components.Error] : undefined);
	const CustomDescription = $derived(components?.Description ? (importMap as Record<string, any>)[components.Description] : undefined);
	const showFieldAi = $derived(
		Boolean(
			field &&
			path &&
			field.type !== 'richText' &&
			(field.ai?.actions?.length ?? 0) > 0 &&
			!readOnlyHint &&
			field.admin?.readOnly !== true &&
			field.readOnly !== true,
		),
	);
</script>

{#snippet labelContent()}
	{#if CustomLabel}
		<svelte:component this={CustomLabel} label={visibleLabel} {required} {htmlFor} />
	{:else}
		<label class="field-label" for={htmlFor}>
			{visibleLabel}
			{#if required}<span class="fw-required">*</span>{/if}
			{#if localized && adminLocale}<span class="localized">— {adminLocale.locale.activeLocale}</span>{/if}
			{#if readOnlyHint}<span class="fw-hint">{t('fields.readOnly')}</span>{/if}
		</label>
	{/if}
{/snippet}

{#snippet errorContent()}
	{#if error}
		<div class="fw-error-wrap">
			{#if CustomError}
				<svelte:component this={CustomError} {error} {path} {field} />
			{:else}
				<span class="fw-error">{error}</span>
			{/if}
		</div>
	{/if}
{/snippet}

{#if inline}
	<div class="fw-row" class:fw-row--error={Boolean(error)}>
		{@render children?.()}
		{#if !hideLabel}
			<div class="fw-label-row">
				{@render labelContent()}
				{#if showFieldAi && field && path}
					<FieldAiActions
						{field}
						{path}
						{value}
						{data}
						{sibling}
						{mode}
						disabled={readOnlyHint}
					/>
				{/if}
			</div>
		{/if}
		{@render errorContent()}
	</div>
{:else}
	{#if !hideLabel}
		<div class="fw-label-row">
			{@render labelContent()}
			{#if showFieldAi && field && path}
				<FieldAiActions
					{field}
					{path}
					{value}
					{data}
					{sibling}
					{mode}
					disabled={readOnlyHint}
				/>
			{/if}
		</div>
	{/if}
{/if}

<div class="fw" class:fw--error={Boolean(error)}>

	{#if !inline}
		<div class="fw-control">
			{@render children?.()}
			{@render errorContent()}
		</div>
	{/if}

	{#if CustomDescription}
	    <svelte:component this={CustomDescription} {field} {path} {value} {data} {sibling} {mode} />
	{:else if visibleDescription}
	    <span class="field-description">{visibleDescription}</span>
	{/if}

	{#if uniqueHint}
	    <span class="fw-hint">{t('fields.unique')}</span>
	{/if}
</div>

<style>

	.fw {
		position: relative;
	}

	.fw-control {
		position: relative;
	}

	.fw-label-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--admin-space-2);
	}

	.fw-label-row :global(.field-label) {
		flex: 1 1 auto;
		min-width: 0;
	}

	.fw-row {
		position: relative;
		display: flex;
		align-items: center;
		gap: var(--admin-space-2);
	}

	.fw-row .field-label {
		padding-bottom: 0;
	}

	.field-label {
        display: flex;
        align-items: center;
        gap: 5px;
        font-size: 13px;
        line-height: 20px;
        font-weight: 400;
        padding-bottom: 5px;
	}

	.localized {
		font-weight: 400;
		font-size: 0.8rem;
		color: var(--admin-fg-muted);
	}

	.fw-required {
		color: var(--theme-error-500);
	}

	.fw-hint {
		font-weight: 400;
		font-size: 0.8rem;
		color: var(--admin-fg-muted);
	}

	.field-description {
        color: var(--theme-elevation-400);
        margin-top: calc(var(--base) / 4);
        display: flex;
	}

	.fw-error-wrap {
		position: absolute;
		right: 0;
		bottom: calc(100% + 8px);
		z-index: 3;
		max-width: 75%;
	}

	.fw-error {
		position: relative;
		display: block;
		margin: 0;
		padding: 4px 8px;
		border-radius: 2px;
		background: var(--theme-error-300);
		color: var(--theme-error-950);
		font-family: var(--font-body, system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif);
		font-size: 13px;
		font-weight: 400;
		line-height: 15px;
		text-align: left;
		white-space: normal;
	}

	.fw-error::after {
		content: '';
		position: absolute;
		right: 10px;
		bottom: -5px;
		width: 0;
		height: 0;
		border-left: 5px solid transparent;
		border-right: 5px solid transparent;
		border-top: 5px solid var(--theme-error-300);
	}
</style>
