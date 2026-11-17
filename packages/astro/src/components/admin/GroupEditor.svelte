<script lang="ts">
	import type { FormFieldMeta } from '@flexicms/core/admin/form-meta';
	import { isFieldDisabled, isFieldRenderable } from '@flexicms/core/admin/field-access';
	import { resolveConfiguredLabel } from '@flexicms/core/flexi/labels';
	import { getTranslation } from '../../svelte-i18n.svelte';
	import FieldRenderer from './FieldRenderer.svelte';
	import { setContext } from 'svelte';
	const translation = getTranslation();

	interface Props {
		field: FormFieldMeta;
		path: string;
		value: Record<string, unknown>;
		data: Record<string, unknown>;
		mode: 'create' | 'edit';
		id?: unknown;
		disabled: boolean;
		errors: Record<string, string>;
		oninput: (path: string, value: Record<string, unknown>) => void;
		onvalidate: (
			nestedPath: string,
			nestedField: FormFieldMeta,
			nestedValue: unknown,
			sibling: Record<string, unknown>,
		) => void;
	}

	let {
		field,
		path,
		value,
		data,
		mode,
		id = undefined,
		disabled,
		errors,
		oninput,
		onvalidate,
	}: Props = $props();

	setContext('flexicms:withinGroup', true);

	const enclosing = $derived(value && typeof value === 'object' ? value : {});

	function handleNestedInput(nestedName: string, nestedValue: unknown) {
		oninput(path, { ...enclosing, [nestedName]: nestedValue });
	}
</script>

<div class="group-field__header">
    {resolveConfiguredLabel(field.label, translation.i18n.language, translation.i18n.fallbackLanguage, field.name)}
</div>
<div class="render-fields">
	{#each field.fields ?? [] as nested, i (nested.name || `ge-${i}`)}
		{#if isFieldRenderable(nested, mode)}
			<FieldRenderer
				field={nested}
				path={`${path}.${nested.name}`}
				value={enclosing[nested.name]}
				data={data}
				sibling={enclosing}
				errors={errors}
				mode={mode}
				id={id}
				disabled={isFieldDisabled(nested, mode, disabled)}
				oninput={(nestedPath, nestedValue) => {
					handleNestedInput(nested.name, nestedValue);
					onvalidate(nestedPath, nested, nestedValue, enclosing);
				}}
			/>
		{/if}
	{/each}
</div>

<style>
	.group-field__header {
		font-weight: 600;
		font-size: 1.05rem;
	}
</style>
