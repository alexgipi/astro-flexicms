<script lang="ts">
	import { getTranslation } from '../../svelte-i18n.svelte';
	const { t } = getTranslation();
	import type { FormFieldMeta } from '@flexicms/core/admin/form-meta';
	import {
		composeVariantTitle,
		type VariantOptionGroup,
		type VariantOptionGroupsBootstrap,
	} from '@flexicms/core/commerce/variant-option-groups';

	interface Props {
		field: FormFieldMeta;
		path: string;
		value: unknown;
		sibling: Record<string, unknown>;
		disabled: boolean;
		required: boolean;
		initialVariantOptions?: VariantOptionGroupsBootstrap | null;
		oninput: (path: string, value: unknown) => void;
		onTitleChange: (title: string) => void;
	}

	let {
		field,
		path,
		value,
		sibling,
		disabled,
		required,
		initialVariantOptions = null,
		oninput,
		onTitleChange,
	}: Props = $props();

	let groups = $state<VariantOptionGroup[]>(initialVariantOptions?.groups ?? []);
	let productTitle = $state(initialVariantOptions?.productTitle ?? '');
	let loading = $state(false);
	let error = $state('');
	let notice = $state('');
	let loadedProductID = $state(initialVariantOptions?.productID ?? '');

	function idOf(raw: unknown): string {
		if (typeof raw === 'string' || typeof raw === 'number') return String(raw);
		if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return '';
		const record = raw as Record<string, unknown>;
		return idOf(record.id ?? record.value);
	}

	function idsOf(raw: unknown): string[] {
		if (!Array.isArray(raw)) return [];
		return raw.map(idOf).filter(Boolean);
	}

	const productID = $derived(idOf(sibling.product));
	const selectedIDs = $derived(idsOf(value));
	const selectedByType = $derived.by(() => {
		const selected = new Map<string, string>();
		for (const id of selectedIDs) {
			for (const group of groups) {
				if (group.options.some((option) => option.id === id)) {
					selected.set(group.id, id);
					break;
				}
			}
		}
		return selected;
	});

	$effect(() => {
		const requestedProductID = productID;
		if (!requestedProductID) {
			groups = [];
			productTitle = '';
			loadedProductID = '';
			loading = false;
			error = '';
			notice = '';
			onTitleChange('');
			return;
		}
		if (initialVariantOptions?.productID === requestedProductID) {
			groups = initialVariantOptions.groups;
			productTitle = initialVariantOptions.productTitle;
			loadedProductID = requestedProductID;
			loading = false;
			error = '';
			return;
		}

		const controller = new AbortController();
		groups = [];
		productTitle = '';
		loading = true;
		error = '';
		notice = '';
		onTitleChange('');
		fetch('/api/admin/variant-options', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			signal: controller.signal,
			body: JSON.stringify({ productID: requestedProductID }),
		})
			.then(async (response) => {
				const body = await response.json() as {
					productTitle?: string;
					groups?: VariantOptionGroup[];
					message?: string;
					error?: string;
				};
				if (!response.ok) throw new Error(body.message ?? body.error ?? 'No se pudieron cargar las opciones.');
				if (controller.signal.aborted) return;
				groups = Array.isArray(body.groups) ? body.groups : [];
				productTitle = typeof body.productTitle === 'string' ? body.productTitle : '';
				loadedProductID = requestedProductID;
				error = '';
				onTitleChange(composeVariantTitle(productTitle, groups, idsOf(value)));
			})
			.catch((cause: unknown) => {
				if (!controller.signal.aborted) {
					error = cause instanceof Error ? cause.message : 'No se pudieron cargar las opciones.';
					groups = [];
					productTitle = '';
					loadedProductID = requestedProductID;
					onTitleChange('');
				}
			})
			.finally(() => {
				if (!controller.signal.aborted) loading = false;
			});
		return () => controller.abort();
	});

	// Product changes can invalidate selected option IDs. Drop only IDs not offered
	// by the newly loaded product and make the correction visible to the editor.
	$effect(() => {
		if (!productID || loadedProductID !== productID || loading || error) return;
		const allowed = new Set(groups.flatMap((group) => group.options.map((option) => option.id)));
		const current = selectedIDs;
		const retained = current.filter((id) => allowed.has(id));
		if (retained.length !== current.length) {
			notice = 'Se quitaron de la selección opciones que no pertenecen al producto actual.';
			oninput(path, retained);
			onTitleChange(composeVariantTitle(productTitle, groups, retained));
		}
	});

	function selectOption(variantTypeID: string, optionID: string) {
		const next = new Map(selectedByType);
		if (optionID) next.set(variantTypeID, optionID);
		else next.delete(variantTypeID);
		const nextIDs = groups.flatMap((group) => {
			const id = next.get(group.id);
			return id ? [id] : [];
		});
		oninput(path, nextIDs);
		onTitleChange(composeVariantTitle(productTitle, groups, nextIDs));
		error = '';
		notice = '';
	}
</script>

<div class="variant-options" data-field={field.name}>
	{#if !productID}
		<p class="variant-options-message">{t('variantOptions.selectProductFirst')}</p>
	{:else if loading && groups.length === 0}
		<p class="variant-options-message" role="status">{t('variantOptions.loading')}</p>
	{:else if error}
		<p class="variant-options-error" role="alert">{error}</p>
	{:else if groups.length === 0}
		<p class="variant-options-message">{t('variantOptions.noTypes')}</p>
	{:else}
		{#each groups as group (group.id)}
			<div class="variant-option-group">
				<label for={`${path}-${group.id}`}>{group.label}</label>
				<select
					id={`${path}-${group.id}`}
					value={selectedByType.get(group.id) ?? ''}
					disabled={disabled || loading || group.options.length === 0}
					required={required}
					onchange={(event) => selectOption(group.id, (event.currentTarget as HTMLSelectElement).value)}
				>
					<option value="">Selecciona {group.label.toLowerCase()}</option>
					{#each group.options as option (option.id)}
						<option value={option.id}>{option.label}</option>
					{/each}
				</select>
				{#if group.options.length === 0}
					<small>{t('variantOptions.noOptions')}</small>
				{/if}
			</div>
		{/each}
	{/if}
	{#if notice}<p class="variant-options-message" role="status">{notice}</p>{/if}
	{#if loading && groups.length > 0}<p class="variant-options-message" role="status">{t('variantOptions.updating')}</p>{/if}
</div>

<style>
	.variant-options {
		display: grid;
		gap: var(--admin-space-3);
	}
	.variant-option-group {
		display: grid;
		gap: var(--admin-space-1);
	}
	.variant-option-group label {
		font-size: 0.875rem;
		font-weight: 600;
	}
	.variant-option-group select {
		width: 100%;
		min-height: 2.5rem;
		padding: 0.5rem 0.75rem;
		border: 1px solid var(--admin-border);
		border-radius: var(--admin-radius-sm);
		background: var(--admin-bg);
		color: var(--admin-fg);
	}
	.variant-option-group small,
	.variant-options-message {
		margin: 0;
		color: var(--admin-fg-muted);
		font-size: 0.875rem;
	}
	.variant-options-error {
		margin: 0;
		color: var(--admin-danger);
		font-size: 0.875rem;
	}
</style>
