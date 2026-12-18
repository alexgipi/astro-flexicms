<script lang="ts">
	import { toast } from 'svelte-sonner';
	import { rowKey } from '@flexicms/core/admin/path';
	import { effectiveFields, formatDraftValue } from '@flexicms/core/admin/field-form';
	import { rehydrateFieldFunction } from '@flexicms/core/flexi/field-functions';
	import type { SerializedFieldFunction } from '@flexicms/core/flexi/field-functions';
	import type { FormFieldMeta, FormBlocksMeta } from '@flexicms/core/admin/form-meta';
	import { isFieldDisabled, isFieldRenderable } from '@flexicms/core/admin/field-access';
	import {
		defaultFieldSingular,
		resolveConfiguredLabel,
	} from '@flexicms/core/flexi/labels';
	import { moveSortableItem, sortableIndexes, sortableList, type SortableEvent } from '@flexicms/core/admin/sortable';
	import FieldRenderer from './FieldRenderer.svelte';
	import CollapsibleRow from './CollapsibleRow.svelte';
	import RowActionsMenu from './RowActionsMenu.svelte';
	import RowAddButton from './RowAddButton.svelte';
	import { rowMenuEntries, type RowMenuItem } from './row-menu';
	import { cloneRow, copyRow as copyRowToClipboard, getRowClipboard } from './row-clipboard.svelte';
	import { getTranslation } from '../../svelte-i18n.svelte';
	const translation = getTranslation();
	const { t } = translation;

	interface Props {
		field: FormFieldMeta;
		path: string;
		value: Array<Record<string, unknown>>;
		data: Record<string, unknown>;
		/** Objeto padre del campo (siblingData para filterOptions). */
		sibling: Record<string, unknown>;
		mode: 'create' | 'edit';
		id?: unknown;
		disabled: boolean;
		errors: Record<string, string>;
		oninput: (path: string, rows: Array<Record<string, unknown>>) => void;
		onvalidate: (
			nestedPath: string,
			nestedField: FormFieldMeta,
			nestedValue: unknown,
			row: Record<string, unknown>,
		) => void;
	}

	let {
		field,
		path,
		value,
		data,
		sibling,
		mode,
		id = undefined,
		disabled,
		errors,
		oninput,
		onvalidate,
	}: Props = $props();

	/** Singular para el botón «Add»: labels.singular o el name singularizado (Payload-style). */
	const singular = $derived(resolveConfiguredLabel(field.labels?.singular, translation.i18n.language, translation.i18n.fallbackLanguage, defaultFieldSingular(field.name)));
	const addLabel = $derived(t('fields.addRow', { label: singular }));
	const minRows = $derived(field.minRows ?? 0);
	const maxRows = $derived(field.maxRows);
	const sortable = $derived(field.isSortable !== false);
	const defaultCollapsed = $derived(field.initCollapsed === true);
	const blocks = $derived<FormBlocksMeta[]>(field.blocks ?? []);
	const clipboard = $derived(getRowClipboard());

	const rows = $derived(
		value.map((row) => (typeof row._key === 'string' ? row : { ...row, _key: rowKey() })),
	);
	const collapsed = $state<Record<string, boolean>>({});
	let drawerOpen = $state(false);
	let insertAfter = $state<number | null>(null);

	const allowed = $derived.by(() => {
		const serialized = field.filterOptions as SerializedFieldFunction | null | undefined;
		if (!serialized) return true;
		const fn = rehydrateFieldFunction<
			(args: { siblingData: Record<string, unknown> }) => string[] | true
		>(serialized);
		if (!fn) return true;
		try {
			return fn({ siblingData: sibling });
		} catch {
			return true;
		}
	});

	const addable = $derived(
		allowed === true ? blocks : blocks.filter((b) => allowed.includes(b.slug)),
	);

	const groups = $derived(
		addable.reduce<Array<{ group: string; items: FormBlocksMeta[] }>>((acc, block) => {
			const group = block.group ?? '';
			let entry = acc.find((e) => e.group === group);
			if (!entry) {
				entry = { group, items: [] };
				acc.push(entry);
			}
			entry.items.push(block);
			return acc;
		}, []),
	);

	function isCollapsed(row: Record<string, unknown>): boolean {
		const key = String(row._key ?? '');
		return collapsed[key] ?? defaultCollapsed;
	}

	function toggle(index: number) {
		const row = rows[index];
		const key = String(row._key ?? '');
		collapsed[key] = !isCollapsed(row);
	}

	function commit(next: Array<Record<string, unknown>>) {
		oninput(path, next);
	}

	const fmt = {
		stringify: (v: unknown) => String(v ?? ''),
		resolveDefault: (v: unknown) => String(v ?? ''),
	};

	function blankBlock(block: FormBlocksMeta): Record<string, unknown> {
		const row: Record<string, unknown> = { _key: rowKey(), blockType: block.slug };
		if (!block.disableBlockName) row.blockName = '';
		for (const nested of effectiveFields(block.fields)) {
			row[nested.name] = formatDraftValue(nested, undefined, mode, fmt, false);
		}
		return row;
	}

	function findBlock(slug: unknown): FormBlocksMeta | undefined {
		return blocks.find((b) => b.slug === String(slug ?? ''));
	}

	function toggleAddDrawer() {
		insertAfter = null;
		drawerOpen = !drawerOpen;
	}

	function openAddBelow(index: number) {
		if (maxRows !== undefined && rows.length >= maxRows) return;
		insertAfter = index;
		drawerOpen = true;
	}

	function addBlock(slug: string) {
		if (maxRows !== undefined && rows.length >= maxRows) return;
		const block = blocks.find((b) => b.slug === slug);
		if (!block) return;
		const next = [...rows];
		const at = insertAfter === null ? next.length : Math.min(insertAfter + 1, next.length);
		next.splice(at, 0, blankBlock(block));
		commit(next);
		drawerOpen = false;
		insertAfter = null;
	}

	function removeBlock(index: number) {
		if (rows.length <= minRows) return;
		commit(rows.filter((_, i) => i !== index));
	}

	function duplicateBlock(index: number) {
		if (maxRows !== undefined && rows.length >= maxRows) return;
		const copy = { ...cloneRow(rows[index]), _key: rowKey() };
		const next = [...rows];
		next.splice(index + 1, 0, copy);
		commit(next);
	}

	function copyBlockRow(index: number) {
		if (!rows[index]) return;
		copyRowToClipboard('blocks', rows[index]);
		toast.success(t('fields.rowCopied'));
	}

	function pasteBlockRow(index: number) {
		if (clipboard?.type !== 'blocks') return;
		const block = findBlock(clipboard.row.blockType);
		if (!block) return;
		const pasted: Record<string, unknown> = {
			...blankBlock(block),
			...cloneRow(clipboard.row),
			_key: rowKey(),
		};
		const next = [...rows];
		next.splice(index, 1, pasted);
		commit(next);
	}

	function menuItemsFor(index: number): RowMenuItem[] {
		const entries = rowMenuEntries({
			type: 'blocks',
			isSortable: sortable,
			isFirst: index === 0,
			isLast: index === rows.length - 1,
			atMaxRows: maxRows !== undefined && rows.length >= maxRows,
			atMinRows: rows.length <= minRows,
			hasClipboard: !!clipboard,
			clipboardAllowed: clipboard?.type === 'blocks' && !!findBlock(clipboard.row.blockType),
			hasAddableBlocks: addable.length > 0,
		});
		return entries.map((entry) => {
			const item: RowMenuItem = {
				id: entry.id,
				icon: entry.icon,
				disabled: entry.disabled,
				label: '',
				onSelect: () => {},
			};
			switch (entry.id) {
				case 'addBelow':
					item.label = t('fields.addBelow');
					item.onSelect = () => openAddBelow(index);
					break;
				case 'duplicate':
					item.label = t('fields.duplicate');
					item.onSelect = () => duplicateBlock(index);
					break;
				case 'copyRow':
					item.label = t('fields.copyRow');
					item.onSelect = () => copyBlockRow(index);
					break;
				case 'pasteRow':
					item.label = t('fields.pasteRow');
					item.onSelect = () => pasteBlockRow(index);
					break;
				case 'remove':
					item.label = t('fields.remove');
					item.onSelect = () => removeBlock(index);
					break;
			}
			return item;
		});
	}

	function onSortEnd(event: SortableEvent) {
		const { oldIndex, newIndex } = sortableIndexes(event);
		if (oldIndex === undefined || newIndex === undefined || oldIndex === newIndex) return;
		commit(moveSortableItem(rows, oldIndex, newIndex));
	}

	function handleRowInput(
		rowIndex: number,
		nestedName: string,
		nestedValue: unknown,
	) {
		const next = rows.map((row, i) =>
			i === rowIndex ? { ...row, [nestedName]: nestedValue } : row,
		);
		commit(next);
	}
</script>

<div
	class="be"
	use:sortableList={{
		disabled: disabled || !sortable,
		draggable: '.fx-row',
		handle: '.fx-drag-handle',
		onEnd: onSortEnd,
	}}
>
	{#each rows as row, i (row._key as string)}
		{@const block = findBlock(row.blockType)}
		{@const rowCollapsed = isCollapsed(row)}
		<CollapsibleRow
			collapsed={rowCollapsed}
			{disabled}
			{sortable}
			toggleLabel={rowCollapsed ? t('fields.expand') : t('fields.collapse')}
			dragLabel={t('fields.dragBlock')}
			dragTitle={t('fields.dragToReorder')}
			onToggle={() => toggle(i)}
		>
			{#snippet header()}
				<div class="be-block-header">
					<span class="be-block-number">{String(i + 1).padStart(2, '0')}</span>
					<span class="be-block-pill">{block ? resolveConfiguredLabel(block.label, translation.i18n.language, translation.i18n.fallbackLanguage, block.slug) : String(row.blockType ?? 'bloque')}</span>
					{#if block && !block.disableBlockName}
						<span class="be-section-title" data-value={String(row.blockName ?? '')}>
							<input
								class="be-name"
								type="text"
								value={String(row.blockName ?? '')}
								placeholder={t('fields.untitled')}
								disabled={disabled}
								oninput={(e) => handleRowInput(i, 'blockName', (e.currentTarget as HTMLInputElement).value)}
							/>
						</span>
					{/if}
				</div>
			{/snippet}
			{#snippet actions()}
				<RowActionsMenu label={t('fields.blockActions')} items={menuItemsFor(i)} {disabled} />
			{/snippet}
			{#snippet children()}
				{#each block?.fields ?? [] as nested, bi (nested.name || `be-${bi}`)}
					{#if isFieldRenderable(nested, mode)}
						<FieldRenderer
							field={nested}
							path={`${path}.${i}${nested.name ? `.${nested.name}` : ''}`}
							value={nested.name ? row[nested.name] : undefined}
							data={data}
							sibling={row}
							errors={errors}
							mode={mode}
							id={id}
							disabled={isFieldDisabled(nested, mode, disabled)}
							oninput={(nestedPath, nestedValue) => {
								const fieldName = nestedPath.split('.').pop() ?? nested.name;
								handleRowInput(i, fieldName, nestedValue);
								if (nested.name) onvalidate(nestedPath, nested, nestedValue, row);
							}}
						/>
					{/if}
				{/each}
			{/snippet}
		</CollapsibleRow>
	{/each}

	<div class="be-footer">
		<div class="be-footer-row">
			<RowAddButton
				label={addLabel}
				disabled={maxRows !== undefined && rows.length >= maxRows || addable.length === 0}
				onclick={toggleAddDrawer}
			/>
			{#if minRows > 0}
				<span class="be-hint">{t('fields.minimum', { count: minRows })}</span>
			{/if}
			{#if maxRows !== undefined}
				<span class="be-hint">{t('fields.maximum', { count: maxRows })}</span>
			{/if}
		</div>
		{#if drawerOpen && addable.length > 0}
			<div class="be-drawer">
				{#each groups as g}
					{#if g.group === ''}
						{#each g.items as block}
							<button
								type="button"
								class="be-item"
								onclick={() => addBlock(block.slug)}
							>{resolveConfiguredLabel(block.label, translation.i18n.language, translation.i18n.fallbackLanguage, block.slug)}</button>
						{/each}
					{:else}
						<div class="be-group">
							<span class="be-group-label">{g.group}</span>
							{#each g.items as block}
								<button
									type="button"
									class="be-item"
									onclick={() => addBlock(block.slug)}
								>{resolveConfiguredLabel(block.label, translation.i18n.language, translation.i18n.fallbackLanguage, block.slug)}</button>
							{/each}
						</div>
					{/if}
				{/each}
			</div>
		{/if}
	</div>
</div>

<style>
	.be {
		display: flex;
		flex-direction: column;
		gap: calc(var(--base, 20px) * 0.5);
		position: relative;
	}

	.be-block-header {
		display: inline-flex;
		align-items: center;
		gap: 7.5px;
		width: 100%;
		max-width: 100%;
		height: 24px;
		overflow: hidden;
	}

	.be-block-number {
		flex-shrink: 0;
		font-size: 13px;
		line-height: 24px;
		color: var(--theme-elevation-800, #2f2f2f);
	}

	.be-block-pill {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		flex-shrink: 0;
		height: 24px;
		padding: 0 calc(var(--base, 20px) * 0.4);
		border-radius: 3px;
		background: var(--theme-elevation-0, #fff);
		color: var(--theme-elevation-800, #2f2f2f);
		font-size: 1rem;
		line-height: 24px;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.be-section-title {
		position: relative;
		z-index: 1;
		display: flex;
		height: 24px;
		min-width: calc(var(--base, 20px) * 4);
		max-width: 100%;
		overflow: hidden;
		pointer-events: all;
	}

	.be-section-title::after {
		content: attr(data-value) ' ';
		visibility: hidden;
		display: block;
		max-width: 100%;
		width: 100%;
		overflow: hidden;
		white-space: nowrap;
		text-overflow: ellipsis;
		font-family: var(--font-body, system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif);
		font-size: calc(var(--base, 20px) * 0.625);
		font-weight: 600;
		line-height: 24px;
		padding: 0;
	}

	.be-name {
		position: absolute;
		inset: 0;
		width: 100%;
		max-width: 100%;
		min-width: min-content;
		height: 24px;
		margin: 0;
		padding: 0;
		border: none;
		border-radius: 0;
		background-color: transparent;
		color: var(--theme-elevation-800, #2f2f2f);
		font-family: var(--font-body, system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif);
		font-size: calc(var(--base, 20px) * 0.625);
		font-weight: 600;
		line-height: 24px;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		resize: none;
		appearance: none;
	}

	.be-name::placeholder {
		color: var(--theme-elevation-450);
		opacity: 1;
	}

	.be-name:hover {
		box-shadow: inset 0 -2px 0 -1px var(--theme-elevation-150, #ddd);
	}

	.be-name:hover,
	.be-name:focus {
		outline: 0;
	}

	.be-name:focus {
		box-shadow: none;
	}

	.be-footer {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: calc(var(--base, 20px) * 0.5);
	}

	.be-footer-row {
		display: flex;
		align-items: center;
		gap: calc(var(--base, 20px) * 0.5);
	}

	.be-drawer {
		display: grid;
		gap: 2px;
		min-width: 15rem;
		padding: 10px;
		border: 1px solid var(--theme-elevation-100, #ebebeb);
		border-radius: 4px;
		background: var(--theme-elevation-0, #fff);
		box-shadow: 0 2px 16px rgba(0, 0, 0, 0.15);
	}

	.be-group {
		display: grid;
		gap: 2px;
	}

	.be-group-label {
		padding: 4px 10px;
		font-size: 0.75rem;
		font-weight: 600;
		color: var(--theme-elevation-500, gray);
	}

	.be-item {
		border: 0;
		border-radius: 3px;
		background: transparent;
		color: var(--theme-elevation-800, #2f2f2f);
		padding: 6px 10px;
		font-family: inherit;
		font-size: 13px;
		line-height: 20px;
		text-align: start;
		cursor: pointer;
	}

	.be-item:hover {
		background: var(--theme-elevation-150, #ddd);
	}

	.be-hint {
		font-size: 0.8rem;
		color: var(--admin-fg-muted);
	}
</style>
