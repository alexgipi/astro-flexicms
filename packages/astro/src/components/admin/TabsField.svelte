<script lang="ts">
	import type { FormFieldMeta, FormTabsMeta } from '@flexicms/core/admin/form-meta';
	import { evalFieldCondition } from '@flexicms/core/admin/field-form';
	import { isFieldDisabled, isFieldRenderable } from '@flexicms/core/admin/field-access';
	import { resolveConfiguredLabel } from '@flexicms/core/flexi/labels';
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

	const operation = $derived(mode === 'create' ? 'create' : 'update');

	const visibleTabs = $derived((field.tabs ?? []).filter((tab) => tabVisible(tab)));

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
		return base ? `${base}.${nested.name}` : nested.name;
	};

	function namedInput(tab: FormTabsMeta, nested: FormFieldMeta, value: unknown) {
		const current: Record<string, unknown> = {};
		const existing = sibling[tab.name as string];
		if (existing && typeof existing === 'object' && !Array.isArray(existing)) {
			Object.assign(current, existing as Record<string, unknown>);
		}
		oninput(tabBasePath(tab), { ...current, [nested.name]: value });
	}
</script>

<div class="tf">
	<div class="tf-bar" role="tablist">
		{#each visibleTabs as tab, i}
			<button
				type="button"
				role="tab"
				class="tf-tab"
				class:tf-tab-active={active === i}
				aria-selected={active === i}
				onclick={() => (active = i)}
			>
				{resolveConfiguredLabel(tab.label, translation.i18n.language, translation.i18n.fallbackLanguage, tab.name ?? '')}
			</button>
		{/each}
	</div>
	<div class="tf-panels">
		{#each visibleTabs as tab, i (tab.name || `tab-${i}`)}
			<div class="tf-panel" class:tf-panel-active={active === i} hidden={active !== i} role="tabpanel">
				{#if tab.description}<p class="tf-desc">{tab.description}</p>{/if}
				{#each tab.fields ?? [] as nested, j (nested.name || `tf-${i}-${j}`)}
					{#if isFieldRenderable(nested, mode)}
						<FieldRenderer
							field={nested}
							path={tabIsNamed(tab) ? childPath(tab, nested) : (basePath ? `${basePath}.${nested.name || ''}` : (nested.name || ''))}
							value={tabIsNamed(tab) ? tabSibling(tab)[nested.name] : sibling[nested.name || '']}
							{data}
							sibling={tabSibling(tab)}
							{errors}
							{mode}
							{id}
							disabled={isFieldDisabled(nested, mode, disabled)}
							oninput={tabIsNamed(tab) ? (p, v) => namedInput(tab, nested, v) : oninput}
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
		display: grid;
		gap: var(--admin-space-2);
	}

	.tf-bar {
		display: flex;
		gap: var(--admin-space-1);
		border-bottom: 1px solid var(--admin-border);
	}

	.tf-tab {
		padding: var(--admin-space-2) var(--admin-space-3);
		border: none;
		border-bottom: 2px solid transparent;
		background: transparent;
		color: var(--admin-fg-muted);
		font-size: 0.95rem;
		font-weight: 500;
		cursor: pointer;
	}

	.tf-tab-active {
		border-bottom-color: var(--admin-accent);
		color: var(--admin-accent);
	}

	.tf-tab:hover:not(.tf-tab-active) {
		color: var(--admin-fg);
	}

	.tf-panels {
		padding-block-start: var(--admin-space-2);
	}

	.tf-panel {
		display: grid;
		gap: var(--admin-space-3);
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
