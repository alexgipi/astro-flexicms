<script lang="ts">
	import type { FormFieldMeta, FormTabsMeta } from '@flexicms/core/admin/form-meta';
	import { evalFieldCondition } from '@flexicms/core/admin/field-form';
	import { countTabErrors } from '@flexicms/core/admin/field-errors';
	import { isFieldDisabled, isFieldRenderable } from '@flexicms/core/admin/field-access';
	import { resolveConfiguredLabel } from '@flexicms/core/flexi/labels';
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

	const operation = $derived(mode === 'create' ? 'create' : 'update');

	const visibleTabs = $derived((field.tabs ?? []).filter((tab) => tabVisible(tab)));
	const tabErrorCounts = $derived(
		new Map(visibleTabs.map((tab) => [tab, countTabErrors(tab, basePath, errors)] as const)),
	);

	let active = $state(0);

	$effect(() => {
		if (active >= visibleTabs.length && visibleTabs.length > 0) active = 0;
	});

	function tabVisible(tab: FormTabsMeta): boolean {
		return evalFieldCondition({ condition: tab.condition ?? null }, data, sibling, operation, basePath);
	}

	const tabIsNamed = (tab: FormTabsMeta): boolean => typeof tab.name === 'string' && tab.name !== '';

	function tabBasePath(tab: FormTabsMeta): string {
		return tabIsNamed(tab) ? (basePath ? `${basePath}.${tab.name}` : (tab.name ?? '')) : basePath;
	}

	function tabSibling(tab: FormTabsMeta): Record<string, unknown> {
		if (!tabIsNamed(tab)) return sibling;
		const value = sibling[tab.name as string];
		return value && typeof value === 'object' && !Array.isArray(value)
			? (value as Record<string, unknown>)
			: {};
	}

	const childPath = (tab: FormTabsMeta, nested: FormFieldMeta): string => {
		const base = tabBasePath(tab);
		return nested.name ? (base ? `${base}.${nested.name}` : nested.name) : base;
	};

	function setNestedValue(
		target: unknown,
		segments: string[],
		nextValue: unknown,
	): unknown {
		if (segments.length === 0) return nextValue;
		const [head, ...tail] = segments;
		const copy: Record<string, unknown> | unknown[] = Array.isArray(target)
			? [...target]
			: target && typeof target === 'object'
				? { ...(target as Record<string, unknown>) }
				: {};
		if (tail.length === 0) {
			(copy as Record<string, unknown>)[head] = nextValue;
			return copy;
		}
		const existing = (copy as Record<string, unknown>)[head];
		const child = existing && typeof existing === 'object'
			? existing
			: {};
		(copy as Record<string, unknown>)[head] = setNestedValue(child, tail, nextValue);
		return copy;
	}

	function namedInput(tab: FormTabsMeta, path: string, value: unknown) {
		if (!tabIsNamed(tab)) {
			oninput(path, value);
			return;
		}
		const current: Record<string, unknown> = {};
		const existing = sibling[tab.name as string];
		if (existing && typeof existing === 'object' && !Array.isArray(existing)) {
			Object.assign(current, existing as Record<string, unknown>);
		}
		const base = tabBasePath(tab);
		const prefix = base ? `${base}.` : '';
		const relativePath = path.startsWith(prefix) ? path.slice(prefix.length) : path;
		oninput(base, setNestedValue(current, relativePath.split('.').filter(Boolean), value) as Record<string, unknown>);
	}
</script>

<div class="tf">
	<div class="tf-bar" role="tablist">
		{#each visibleTabs as tab, i}
			{@const tabErrorCount = tabErrorCounts.get(tab) ?? 0}
			<button
				type="button"
				role="tab"
				class="tf-tab"
				class:tf-tab-active={active === i}
				class:tf-tab-error={tabErrorCount > 0}
				aria-selected={active === i}
				onclick={() => (active = i)}
			>
				<span class="tf-tab-label"
					>{resolveConfiguredLabel(tab.label, translation.i18n.language, translation.i18n.fallbackLanguage, tab.name ?? '')}</span
				>
				<ErrorPill count={tabErrorCount} circular />
			</button>
		{/each}
	</div>
	<div class="tf-panels">
		{#each visibleTabs as tab, i (tab.name || `tab-${i}`)}
			{@const tabErrorCount = tabErrorCounts.get(tab) ?? 0}
			<div class="tf-panel" class:tf-panel-active={active === i} hidden={active !== i} role="tabpanel">
				{#if tab.description}<p class="tf-desc">{tab.description}</p>{/if}
				{#if tabErrorCount > 0}
					<div class="tf-panel-errors">
						<ErrorPill count={tabErrorCount} />
					</div>
				{/if}
				{#each tab.fields ?? [] as nested, j (nested.name || `tf-${i}-${j}`)}
					{#if isFieldRenderable(nested, mode)}
						<FieldRenderer
							field={nested}
							path={tabIsNamed(tab) ? childPath(tab, nested) : (nested.name ? (basePath ? `${basePath}.${nested.name}` : nested.name) : basePath)}
							value={nested.name ? (tabIsNamed(tab) ? tabSibling(tab)[nested.name] : sibling[nested.name]) : undefined}
							{data}
							sibling={tabSibling(tab)}
							{errors}
							{mode}
							{id}
							disabled={isFieldDisabled(nested, mode, disabled)}
							oninput={tabIsNamed(tab) ? (p, v) => namedInput(tab, p, v) : oninput}
							autogenActive={autogenActive}
							{onAutogenToggle}
							{onSourceSlug}
							{liveValidate}
						/>
					{/if}
				{/each}
			</div>
		{/each}
	</div>
</div>

<style>
	.tf {
    	margin-top: 40px;
        margin-left: calc(var(--gutter-h) * -1);
        margin-right: calc(var(--gutter-h) * -1);
        margin-bottom: 20px;
	}

	.tf-bar {
    	display: flex;
        gap: 20px;
        border-bottom: 1px solid var(--admin-border);
        padding-inline: var(--gutter-h);
        margin-bottom: 20px;
	}

	.tf-tab {
        display: flex;
        align-items: center;
        gap: 10px;
        padding: 0 0 20px;
        border: none;
        background: transparent;
        color: var(--theme-elevation-800);
        font-size: 16px;
        line-height: 20px;
        font-weight: 500;
        cursor: pointer;
        opacity: 0.5;
        position: relative;
        white-space: nowrap;

        &::after {
            content: "";
            background: var(--theme-elevation-800);
            opacity: 0;
            height: 1px;
            position: absolute;
            bottom: -1px;
            left: 0px;
            right: 0px;
        }

        &:hover:not(.tf-tab-active) {
            opacity: 0.75;

            &::after {
                opacity: 0.2;
            }
	    }
	}

	.tf-tab-active {
        opacity: 1;

        &::after {
            height: 2px;
            opacity: 1 !important;
        }
	}

	.tf-tab-error {
        color: var(--theme-error-500);
        opacity: 1;

        &::after {
            background: var(--theme-error-500);
            opacity: 1;
        }
	}

	.tf-panels {
        padding: 0 var(--gutter-h);
	}

	.tf-panel {
		display: grid;
	}

	.tf-panel-errors {
		display: flex;
		margin-bottom: 10px;
	}

	.tf-panel[hidden] {
		display: none;
	}

	.tf-desc {
		margin: 0;
		font-size: 0.85rem;
		color: var(--admin-fg-muted);
	}
</style>
