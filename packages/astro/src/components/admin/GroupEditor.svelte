<script lang="ts">
	import type { FormFieldMeta } from '@flexicms/core/admin/form-meta';
	import { countGroupErrors } from '@flexicms/core/admin/field-errors';
	import { isFieldDisabled, isFieldRenderable } from '@flexicms/core/admin/field-access';
	import { formatFieldLabel, resolveConfiguredLabel } from '@flexicms/core/flexi/labels';
	import { getTranslation } from '../../svelte-i18n.svelte';
	import FieldRenderer from './FieldRenderer.svelte';
	import ErrorPill from './ErrorPill.svelte';
	import { setContext } from 'svelte';
	const translation = getTranslation();

	interface Props {
		field: FormFieldMeta;
		/** Modo estructural: path del grupo (`address`) y su valor. */
		path?: string;
		value?: Record<string, unknown>;
		data: Record<string, unknown>;
		mode: 'create' | 'edit';
		id?: unknown;
		disabled: boolean;
		errors: Record<string, string>;
		sibling?: Record<string, unknown>;
		basePath?: string;
		oninput: (path: string, value: unknown) => void;
		onvalidate?: (
			nestedPath: string,
			nestedField: FormFieldMeta,
			nestedValue: unknown,
			sibling: Record<string, unknown>,
		) => void;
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
		path = '',
		value = {},
		data,
		mode,
		id = undefined,
		disabled,
		errors,
		sibling = value,
		basePath = '',
		oninput,
		onvalidate,
		autogenActive = false,
		onAutogenToggle = undefined,
		onSourceSlug = undefined,
		liveValidate = undefined,
	}: Props = $props();

	const isPresentational = !field.name;
	const errorCount = $derived(countGroupErrors(field, path, basePath, errors));

	// Any group establishes the visual nesting context, even when it is
	// presentational and its fields share the surrounding data object.
	setContext('flexicms:withinGroup', true);

	const enclosing = $derived(
		isPresentational
			? (sibling && typeof sibling === 'object' ? sibling : {})
			: (value && typeof value === 'object' ? value : {}),
	);

	function setNestedValue(
		target: Record<string, unknown>,
		segments: string[],
		nextValue: unknown,
	): Record<string, unknown> {
		if (segments.length === 0) {
			return nextValue && typeof nextValue === 'object' && !Array.isArray(nextValue)
				? (nextValue as Record<string, unknown>)
				: target;
		}
		const [head, ...tail] = segments;
		const copy: Record<string, unknown> = Array.isArray(target)
			? ([...target] as unknown as Record<string, unknown>)
			: { ...target };
		if (tail.length === 0) {
			copy[head] = nextValue;
			return copy;
		}
		const existing = copy[head];
		const child: Record<string, unknown> =
			existing && typeof existing === 'object'
				? (Array.isArray(existing)
					? ([...existing] as unknown as Record<string, unknown>)
					: { ...(existing as Record<string, unknown>) })
				: {};
		copy[head] = setNestedValue(child, tail, nextValue);
		return copy;
	}

	function siblingAtPath(target: Record<string, unknown>, relativePath: string): Record<string, unknown> {
		const segments = relativePath.split('.').filter(Boolean).slice(0, -1);
		let current: unknown = target;
		for (const segment of segments) {
			if (!current || typeof current !== 'object') return target;
			current = (current as Record<string, unknown>)[segment];
		}
		return current && typeof current === 'object' && !Array.isArray(current)
			? (current as Record<string, unknown>)
			: target;
	}

	function pathWithinGroup(nestedPath: string): string {
		const prefix = path ? `${path}.` : '';
		return nestedPath.startsWith(prefix) ? nestedPath.slice(prefix.length) : nestedPath;
	}

	function handleNestedInput(nestedPath: string, nestedValue: unknown) {
		if (isPresentational) {
			oninput(nestedPath, nestedValue);
		} else {
			oninput(path, setNestedValue(enclosing, pathWithinGroup(nestedPath).split('.').filter(Boolean), nestedValue));
		}
	}
</script>

{#if !isPresentational || field.label}
	<div class="group-field__header" class:group-field__header--error={errorCount > 0}>
		<header>
			<h3 class="group-field__title">
				<span class="field-label" for="field-{field.name}">
					{resolveConfiguredLabel(field.label, translation.i18n.language, translation.i18n.fallbackLanguage, formatFieldLabel(field.name ?? ''))}
				</span>
			</h3>
		</header>
		<ErrorPill count={errorCount} />
	</div>
{/if}
<div class="render-fields render-fields--margins-small">
	{#each field.fields ?? [] as nested, i (nested.name || `ge-${i}`)}
		{#if isFieldRenderable(nested, mode)}
			<FieldRenderer
				field={nested}
				path={isPresentational
					? (nested.name
						? (basePath ? `${basePath}.${nested.name}` : nested.name)
						: basePath)
					: (nested.name ? `${path}.${nested.name}` : path)}
				value={nested.name ? enclosing[nested.name] : undefined}
				data={data}
				sibling={enclosing}
				errors={errors}
				mode={mode}
				id={id}
				disabled={isFieldDisabled(nested, mode, disabled)}
				oninput={(nestedPath, nestedValue) => {
					handleNestedInput(nestedPath, nestedValue);
					if (!isPresentational && nested.name) {
						onvalidate?.(nestedPath, nested, nestedValue, siblingAtPath(enclosing, pathWithinGroup(nestedPath)));
					}
				}}
				{autogenActive}
				{onAutogenToggle}
				{onSourceSlug}
				{liveValidate}
			/>
		{/if}
	{/each}
</div>

<style>
    .group-field__header {
        margin-bottom: calc(var(--base) / 2);
        align-items: center;
        gap: 10px;
        display: flex;
    }

    .group-field__header--error,
    .group-field__header--error .field-label {
        color: var(--theme-error-500);
    }

    .group-field__header > header {
        gap: calc(var(--base) / 4);
        flex-direction: column;
        display: flex;
    }

    .group-field__title {
        margin-bottom: 0;
    }
</style>
