<script lang="ts">
	import type { FormFieldMeta } from '@flexicms/core/admin/form-meta';
	import { countErrorsInFields } from '@flexicms/core/admin/field-errors';
	import { collapsibleContentData } from '@flexicms/core/admin/field-form';
	import { isFieldDisabled, isFieldRenderable } from '@flexicms/core/admin/field-access';
	import { formatFieldLabel, resolveFieldLabel } from '@flexicms/core/flexi/labels';
	import { getTranslation } from '../../svelte-i18n.svelte';
	import FieldRenderer from './FieldRenderer.svelte';
	import ErrorPill from './ErrorPill.svelte';
	const translation = getTranslation();

	interface Props {
		field: FormFieldMeta;
		basePath: string;
		sibling: Record<string, unknown>;
		data: Record<string, unknown>;
		mode: 'create' | 'edit';
		id?: unknown;
		disabled: boolean;
		errors: Record<string, string>;
		oninput: (path: string, value: unknown) => void;
		autogenActive?: boolean;
		onAutogenToggle?: (checked: boolean) => void;
		onSourceSlug?: () => void;
		liveValidate?: (
			path: string,
			field: FormFieldMeta,
			newValue: unknown,
		) => string | undefined;
	}

	let {
		field,
		basePath,
		sibling,
		data,
		mode,
		id = undefined,
		disabled,
		errors,
		oninput,
		autogenActive = false,
		onAutogenToggle = undefined,
		onSourceSlug = undefined,
		liveValidate = undefined,
	}: Props = $props();

	let open = $state(field.initCollapsed !== true);
	const errorCount = $derived(countErrorsInFields(field.fields ?? [], basePath, errors));
	/** `data` del label dinámico: solo los campos contenidos en este collapsible. */
	const contentData = $derived(collapsibleContentData(field.fields, sibling));
	const label = $derived(
		resolveFieldLabel({
			label: field.label,
			labelFunction: field.labelFunction,
			data: contentData,
			path: basePath,
			language: translation.i18n.language,
			fallbackLanguage: translation.i18n.fallbackLanguage,
			fallback: formatFieldLabel(field.name),
		}),
	);
</script>

<details
	class="cf"
	class:cf-disabled={disabled}
	class:cf-error={errorCount > 0}
	open={open}
	ontoggle={(e) => (open = (e.currentTarget as HTMLDetailsElement).open)}
>
	<summary class="cf-summary">
		<span class="cf-heading">
			<span class="cf-label">{label}</span>
			<ErrorPill count={errorCount} />
		</span>
		<svg
			class="cf-chevron"
			viewBox="0 0 20 20"
			xmlns="http://www.w3.org/2000/svg"
			aria-hidden="true"
		>
			<path
				d="M14 8L10 12L6 8"
				fill="none"
				stroke="currentColor"
				stroke-width="1"
				stroke-linecap="square"
			></path>
		</svg>
	</summary>
	<div class="cf-body">
		{#each field.fields ?? [] as nested, i (nested.name || `cf-${i}`)}
			{#if isFieldRenderable(nested, mode)}
				<FieldRenderer
					field={nested}
					path={basePath ? `${basePath}.${nested.name || ''}` : (nested.name || '')}
					value={sibling[nested.name || '']}
					{data}
					sibling={sibling}
					{errors}
					{mode}
					{id}
					disabled={isFieldDisabled(nested, mode, disabled)}
					oninput={oninput}
					autogenActive={autogenActive}
					{onAutogenToggle}
					{onSourceSlug}
					{liveValidate}
				/>
			{/if}
		{/each}
	</div>
</details>

<style>
	.cf {
		margin: 40px 0;
		border: 1px solid var(--theme-elevation-200);
		border-radius: 4px;
		background: var(--theme-bg);
		transition: border-color 0.1s cubic-bezier(0, 0.2, 0.2, 1);
	}

	.cf:hover {
		border-color: var(--theme-elevation-300);
	}

	.cf-error,
	.cf-error:hover {
		border-color: var(--theme-error-400);
	}

	.cf-error .cf-summary {
		background: var(--theme-error-100);
		color: var(--theme-error-950);
	}

	.cf-error .cf-summary:hover {
		background: var(--theme-error-150);
	}

	.cf-summary {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
		height: 40px;
		padding: 0 12px 0 16px;
		border-radius: 3px;
		background: var(--theme-elevation-50);
		color: var(--theme-elevation-1000);
		font-size: 13px;
		font-weight: 400;
		line-height: 24px;
		list-style: none;
		cursor: pointer;
		user-select: none;
		outline: none;
	}

	.cf-heading {
		display: flex;
		align-items: center;
		gap: 10px;
		min-width: 0;
	}

	.cf-summary::-webkit-details-marker {
		display: none;
	}

	.cf[open] .cf-summary {
		border-radius: 3px 3px 0 0;
	}

	.cf-summary:hover {
		background: var(--theme-elevation-100);
	}

	.cf-summary:focus-visible {
		outline: 2px solid var(--theme-elevation-1000);
		outline-offset: -2px;
	}

	.cf-label {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.cf-chevron {
		flex-shrink: 0;
		width: 20px;
		height: 20px;
		color: var(--theme-elevation-1000);
		transition: transform 0.15s ease;
	}

	.cf[open] .cf-chevron {
		transform: rotate(180deg);
	}

	.cf-body {
		padding: 20px;
		border-radius: 0 0 3px 3px;
		background: var(--theme-bg);
	}

	.cf-disabled {
		opacity: 0.7;
	}
</style>
