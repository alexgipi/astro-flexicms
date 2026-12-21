<script lang="ts">
	import { toast } from 'svelte-sonner';
	import { rowId, rowKey } from '@flexicms/core/admin/path';
	import { effectiveFields, formatDraftValue, refreshNestedRowIds } from '@flexicms/core/admin/field-form';
	import { countErrorsUnderPrefix, countRowErrors } from '@flexicms/core/admin/field-errors';
	import type { FormFieldMeta } from '@flexicms/core/admin/form-meta';
	import {
		isSerializedFieldFunction,
		rehydrateFieldFunction,
	} from '@flexicms/core/flexi/field-functions';
	import { isFieldDisabled, isFieldRenderable } from '@flexicms/core/admin/field-access';
	import {
		defaultFieldSingular,
		formatFieldLabel,
		resolveConfiguredLabel,
	} from '@flexicms/core/flexi/labels';
	import { moveSortableItem, sortableIndexes, sortableList, type SortableEvent } from '@flexicms/core/admin/sortable';
	import FieldRenderer from './FieldRenderer.svelte';
	import CollapsibleRow from './CollapsibleRow.svelte';
	import RowActionsMenu from './RowActionsMenu.svelte';
	import RowAddButton from './RowAddButton.svelte';
	import ErrorPill from './ErrorPill.svelte';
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
		mode,
		id = undefined,
		disabled,
		errors,
		oninput,
		onvalidate,
	}: Props = $props();

	/** Label del header: el configurado o, por defecto, el name formateado (Payload-style). */
	const arrayLabel = $derived(resolveConfiguredLabel(field.label, translation.i18n.language, translation.i18n.fallbackLanguage, formatFieldLabel(field.name)));
	/** Singular para el botón «Add»: labels.singular o el name singularizado (Payload-style). */
	const singular = $derived(resolveConfiguredLabel(field.labels?.singular, translation.i18n.language, translation.i18n.fallbackLanguage, defaultFieldSingular(field.name)));
	const addLabel = $derived(field.addRowLabel ?? t('fields.addRow', { label: singular }));
	const minRows = $derived(field.minRows ?? 0);
	const maxRows = $derived(field.maxRows);
	const sortable = $derived(field.isSortable !== false);
	const defaultCollapsed = $derived(field.initCollapsed === true);
	const insertCollapsed = $derived(field.insertCollapsed === true);
	const clipboard = $derived(getRowClipboard());

	const rows = $derived(
		value.map((row) => (typeof row._key === 'string' ? row : { ...row, _key: rowKey() })),
	);
	const errorCount = $derived(countErrorsUnderPrefix(errors, path));
	const rowErrorCounts = $derived(rows.map((_, index) => countRowErrors(errors, path, index)));
	const collapsed = $state<Record<string, boolean>>({});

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

	function blankRow(): Record<string, unknown> {
		const row: Record<string, unknown> = { _key: rowKey(), id: rowId() };
		for (const nested of effectiveFields(field.fields ?? [])) {
			row[nested.name] = formatDraftValue(nested, undefined, mode, {
				stringify: (v) => String(v ?? ''),
				resolveDefault: (v) => String(v ?? ''),
			}, false);
		}
		return row;
	}

	function addRow() {
		if (maxRows !== undefined && rows.length >= maxRows) return;
		const row = blankRow();
		collapsed[String(row._key)] = insertCollapsed;
		commit([...rows, row]);
	}

	function addRowBelow(index: number) {
		if (maxRows !== undefined && rows.length >= maxRows) return;
		const row = blankRow();
		collapsed[String(row._key)] = insertCollapsed;
		const next = [...rows];
		next.splice(index + 1, 0, row);
		commit(next);
	}

	function removeRow(index: number) {
		if (rows.length <= minRows) return;
		commit(rows.filter((_, i) => i !== index));
	}

	function duplicateRow(index: number) {
		if (maxRows !== undefined && rows.length >= maxRows) return;
		const copy = { ...cloneRow(rows[index]), _key: rowKey(), id: rowId() };
		refreshNestedRowIds(field.fields ?? [], copy);
		collapsed[String(copy._key)] = insertCollapsed;
		const next = [...rows];
		next.splice(index + 1, 0, copy);
		commit(next);
	}

	function copyArrayRow(index: number) {
		if (!rows[index]) return;
		copyRowToClipboard('array', rows[index]);
		toast.success(t('fields.rowCopied'));
	}

	function pasteArrayRow(index: number) {
		if (clipboard?.type !== 'array') return;
		const pasted: Record<string, unknown> = {
			...blankRow(),
			...cloneRow(clipboard.row),
			_key: rowKey(),
			id: rowId(),
		};
		refreshNestedRowIds(field.fields ?? [], pasted);
		collapsed[String(pasted._key)] = insertCollapsed;
		const next = [...rows];
		next.splice(index, 1, pasted);
		commit(next);
	}

	function moveRow(index: number, dir: -1 | 1) {
		const target = index + dir;
		if (target < 0 || target >= rows.length) return;
		const next = [...rows];
		const [row] = next.splice(index, 1);
		next.splice(target, 0, row);
		commit(next);
	}

	function menuItemsFor(index: number): RowMenuItem[] {
		const entries = rowMenuEntries({
			type: 'array',
			isSortable: sortable,
			isFirst: index === 0,
			isLast: index === rows.length - 1,
			atMaxRows: maxRows !== undefined && rows.length >= maxRows,
			atMinRows: rows.length <= minRows,
			hasClipboard: !!clipboard,
			clipboardAllowed: clipboard?.type === 'array',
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
				case 'moveUp':
					item.label = t('fields.moveUp');
					item.onSelect = () => moveRow(index, -1);
					break;
				case 'moveDown':
					item.label = t('fields.moveDown');
					item.onSelect = () => moveRow(index, 1);
					break;
				case 'addBelow':
					item.label = t('fields.addBelow');
					item.onSelect = () => addRowBelow(index);
					break;
				case 'duplicate':
					item.label = t('fields.duplicate');
					item.onSelect = () => duplicateRow(index);
					break;
				case 'copyRow':
					item.label = t('fields.copyRow');
					item.onSelect = () => copyArrayRow(index);
					break;
				case 'pasteRow':
					item.label = t('fields.pasteRow');
					item.onSelect = () => pasteArrayRow(index);
					break;
				case 'remove':
					item.label = t('fields.remove');
					item.onSelect = () => removeRow(index);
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

	function collapseAll() {
		for (const row of rows) collapsed[String(row._key)] = true;
	}

	function showAll() {
		for (const row of rows) collapsed[String(row._key)] = false;
	}

	function rowLabelFor(row: Record<string, unknown>, index: number): string {
		const rl = field.rowLabel;
		let out = '';
		if (typeof rl === 'string') {
			const v = row[rl];
			out = v === null || v === undefined ? '' : String(v);
		} else if (isSerializedFieldFunction(rl)) {
			const fn = rehydrateFieldFunction<
				(row: Record<string, unknown>, index: number) => string | undefined
			>(rl);
			if (fn) {
				try {
					const v = fn(row, index);
					out = v === null || v === undefined ? '' : String(v);
				} catch {
					out = '';
				}
			}
		}
		return out.trim();
	}
</script>

<div
	class="ae array-field"
	use:sortableList={{
		disabled: disabled || !sortable,
		draggable: '.fx-row',
		handle: '.fx-drag-handle',
		onEnd: onSortEnd,
	}}
>
	<header class="array-field__header" class:array-field__header--error={errorCount > 0}>
		<div class="array-field__header-wrap">
			<div class="array-field__header-content">
				<h3 class="array-field__title">
					<span class="array-field__label">{arrayLabel}</span>
				</h3>
				<ErrorPill count={errorCount} />
			</div>
			{#if rows.length > 0}
				<div class="ae-bulk">
					<button
						type="button"
						class="ae-btntext"
						disabled={rows.every((row) => isCollapsed(row))}
						onclick={collapseAll}
					>
						{t('fields.collapseAll')}
					</button>
					<button
						type="button"
						class="ae-btntext"
						disabled={rows.every((row) => !isCollapsed(row))}
						onclick={showAll}
					>
						{t('fields.showAll')}
					</button>
				</div>
			{/if}
		</div>
	</header>

	{#each rows as row, i (row._key as string)}
		{@const rowCollapsed = isCollapsed(row)}
		{@const rowErrorCount = rowErrorCounts[i] ?? 0}
		<CollapsibleRow
			collapsed={rowCollapsed}
			{disabled}
			{sortable}
			hasError={rowErrorCount > 0}
			toggleLabel={rowCollapsed ? t('fields.expand') : t('fields.collapse')}
			dragLabel={t('fields.dragRow')}
			dragTitle={t('fields.dragToReorder')}
			onToggle={() => toggle(i)}
		>
			{#snippet header()}
				<div class="ae-row-header">
					<span class="ae-row-label" class:ae-row-label--error={rowErrorCount > 0}>{rowLabelFor(row, i) || `${singular} ${String(i + 1).padStart(2, '0')}`}</span>
					<ErrorPill count={rowErrorCount} />
				</div>
			{/snippet}
			{#snippet actions()}
				<RowActionsMenu label={t('fields.rowActions')} items={menuItemsFor(i)} {disabled} />
			{/snippet}
			{#snippet children()}
				{#each field.fields ?? [] as nested, fi (nested.name || `af-${fi}`)}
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

	<div class="ae-footer">
		<div class="ae-footer-row">
			<RowAddButton
				label={addLabel}
				disabled={maxRows !== undefined && rows.length >= maxRows}
				onclick={addRow}
			/>
			{#if minRows > 0}
				<span class="ae-hint">{t('fields.minimum', { count: minRows })}</span>
			{/if}
			{#if maxRows !== undefined}
				<span class="ae-hint">{t('fields.maximum', { count: maxRows })}</span>
			{/if}
		</div>
	</div>
</div>

<style>
	.ae {
		display: flex;
		flex-direction: column;
		gap: calc(var(--base, 20px) * 0.5);
		position: relative;
	}

	.array-field__header-wrap {
		display: flex;
		justify-content: space-between;
		align-items: flex-end;
		width: 100%;
	}

	.array-field__header-content {
		display: flex;
		align-items: center;
		gap: 10px;
	}

	.array-field__title {
		margin: 0;
		font-family: var(--font-body, system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif);
		font-size: 20px;
		font-weight: 500;
		line-height: 24px;
		color: var(--theme-elevation-800, #2f2f2f);
	}

	.array-field__header--error .array-field__title,
	.array-field__header--error .array-field__label {
		color: var(--theme-error-500);
	}

	.ae-bulk {
		display: flex;
		align-items: center;
	}

	.ae-btntext {
		margin: 0 0 0 10px;
		padding: 0;
		border: 0;
		background: none;
		color: var(--theme-elevation-800, #2f2f2f);
		font-family: var(--font-body, system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif);
		font-size: 13px;
		font-weight: 400;
		line-height: 20px;
		cursor: pointer;
	}

	.ae-btntext:hover:not(:disabled),
	.ae-btntext:focus-visible {
		color: var(--theme-elevation-600, #656565);
		text-decoration: underline;
	}

	.ae-btntext:disabled {
		color: var(--theme-elevation-800, #2f2f2f);
		cursor: default;
	}

	.ae-row-header {
		display: flex;
		align-items: center;
		gap: 10px;
		height: 24px;
	}

	.ae-row-label {
		font-size: 13px;
		line-height: 24px;
		color: var(--theme-elevation-800, #2f2f2f);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.ae-row-label--error {
		color: var(--theme-error-950);
	}

	.ae-footer {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: calc(var(--base, 20px) * 0.5);
	}

	.ae-footer-row {
		display: flex;
		align-items: center;
		gap: calc(var(--base, 20px) * 0.5);
	}

	.ae-hint {
		font-size: 0.8rem;
		color: var(--admin-fg-muted);
	}
</style>
