<script lang="ts">
	import type { FormFieldMeta } from '@flexicms/core/admin/form-meta';
	import { isFieldDisabled, isFieldRenderable } from '@flexicms/core/admin/field-access';
	import FieldRenderer from './FieldRenderer.svelte';

	interface Props {
		field: FormFieldMeta;
		/** Path base del padre (los hijos de row viven al mismo nivel que row). */
		basePath: string;
		/** Objeto sobre el que leen/escriben los hijos (draft/fila/group). */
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
</script>

<div class="f-row" class:f-row-disabled={disabled}>
	{#each field.fields ?? [] as nested, i (nested.name || `rf-${i}`)}
		{#if isFieldRenderable(nested, mode)}
			<div
				class="f-row__field"
				style:flex={nested.width !== undefined ? `1 0 ${Math.min(Math.max(nested.width, 0), 100)}%` : '1 1 0'}
			>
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
			</div>
		{/if}
	{/each}
</div>

<style>
	.f-row {
		display: flex;
		flex-wrap: wrap;
		gap: var(--admin-space-3);
		align-items: flex-start;
	}

	.f-row__field {
		min-width: 0;
	}

	.f-row-disabled .f-row__field {
		opacity: 0.7;
	}
</style>
