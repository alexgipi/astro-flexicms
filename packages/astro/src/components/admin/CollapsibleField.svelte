<script lang="ts">
	import type { FormFieldMeta } from '@flexicms/core/admin/form-meta';
	import { isFieldDisabled, isFieldRenderable } from '@flexicms/core/admin/field-access';
	import { formatFieldLabel, resolveConfiguredLabel } from '@flexicms/core/flexi/labels';
	import { getTranslation } from '../../svelte-i18n.svelte';
	import FieldRenderer from './FieldRenderer.svelte';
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
</script>

<details class="cf" class:cf-disabled={disabled} open={open} ontoggle={(e) => (open = (e.currentTarget as HTMLDetailsElement).open)}>
	<summary class="cf-summary">{resolveConfiguredLabel(field.label, translation.i18n.language, translation.i18n.fallbackLanguage, formatFieldLabel(field.name))}</summary>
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
		margin: 0;
		border: 1px solid var(--admin-border);
		border-radius: var(--admin-radius-sm);
		background: var(--admin-bg);
	}

	.cf-summary {
		cursor: pointer;
		padding: var(--admin-space-2) var(--admin-space-3);
		font-weight: 600;
		font-size: 1rem;
		list-style: revert;
	}

	.cf-body {
		display: grid;
		gap: var(--admin-space-3);
		padding: var(--admin-space-2) var(--admin-space-3);
	}

	.cf-disabled {
		opacity: 0.7;
	}
</style>
