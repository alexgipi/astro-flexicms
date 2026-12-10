<script lang="ts">
	import { rowKey } from '@flexicms/core/admin/path';
	import { effectiveFields, formatDraftValue } from '@flexicms/core/admin/field-form';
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

	const rows = $derived(
		value.map((row) => (typeof row._key === 'string' ? row : { ...row, _key: rowKey() })),
	);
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
		const row: Record<string, unknown> = { _key: rowKey() };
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
		commit([...rows, blankRow()]);
	}

	function removeRow(index: number) {
		if (rows.length <= minRows) return;
		commit(rows.filter((_, i) => i !== index));
	}

	function duplicateRow(index: number) {
		if (maxRows !== undefined && rows.length >= maxRows) return;
		const clone: Record<string, unknown> = {};
		for (const [k, v] of Object.entries(rows[index])) {
			if (k === '_key') continue;
			clone[k] = Array.isArray(v)
				? (v as unknown[]).map((item) =>
						item && typeof item === 'object' ? { ...(item as Record<string, unknown>) } : item,
					)
				: v;
		}
		const next = [...rows];
		next.splice(index + 1, 0, { ...clone, _key: rowKey() });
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
	class:ae-disabled={disabled}
	use:sortableList={{
		disabled: disabled || !sortable,
		draggable: '.ae-row',
		handle: '.ae-drag-handle',
		onEnd: onSortEnd,
	}}
>
	<header class="array-field__header">
		<div class="array-field__header-wrap">
			<div class="array-field__header-content">
				<h3 class="array-field__title">
					<span class="field-label" for="field-{field.name}">{arrayLabel}</span>
				</h3>
			</div>
			{#if rows.length > 0}
				<span class="ae-bulk">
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
				</span>
			{/if}
		</div>
	</header>

	{#each rows as row, i (row._key as string)}
		<fieldset class="ae-row" disabled={disabled}>
			<div class="ae-head">
				<button
					type="button"
					class="ae-toggle"
					aria-label={isCollapsed(row) ? t('fields.expand') : t('fields.collapse')}
					onclick={() => toggle(i)}
				>
					{isCollapsed(row) ? '▸' : '▾'}
				</button>
				{#if sortable}
					<button type="button" class="ae-drag-handle" disabled={disabled} aria-label={t('fields.dragRow')} title={t('fields.dragToReorder')}>⠿</button>
				{/if}
				<span class="ae-title">
					{rowLabelFor(row, i) || `${singular} ${i + 1}`}
				</span>
				<span class="ae-tools">
					{#if sortable}
						<button
							type="button"
							class="ae-btn"
							disabled={i === 0}
							aria-label={t('fields.moveUp')}
							onclick={() => moveRow(i, -1)}
						>↑</button>
						<button
							type="button"
							class="ae-btn"
							disabled={i === rows.length - 1}
							aria-label={t('fields.moveDown')}
							onclick={() => moveRow(i, 1)}
						>↓</button>
					{/if}
					<button
						type="button"
						class="ae-btn"
						aria-label={t('fields.duplicate')}
						onclick={() => duplicateRow(i)}
					>⧉</button>
					<button
						type="button"
						class="ae-btn ae-btn-danger"
						disabled={rows.length <= minRows}
						aria-label={t('fields.delete')}
						onclick={() => removeRow(i)}
					>✕</button>
				</span>
			</div>
			{#if !isCollapsed(row)}
				<div class="ae-body">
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
				</div>
			{/if}
		</fieldset>
	{/each}

	<div class="ae-footer">
		<button
			type="button"
			class="ae-add"
			disabled={maxRows !== undefined && rows.length >= maxRows}
			onclick={addRow}
		>
			{addLabel}
		</button>
		{#if minRows > 0}
			<span class="ae-hint">{t('fields.minimum', { count: minRows })}</span>
		{/if}
		{#if maxRows !== undefined}
			<span class="ae-hint">{t('fields.maximum', { count: maxRows })}</span>
		{/if}
	</div>
</div>

<style>

	.array-field, .array-field__header {
        gap: calc(var(--base) / 2);
        flex-direction: column;
        display: flex;
	}

	.array-field__header-wrap {
        justify-content: space-between;
        align-items: flex-end;
        width: 100%;
        display: flex;
	}

	.array-field__header-content {
        align-items: center;
        gap: 10px;
        display: flex;
	}

	.array-field__title {
        margin-bottom: 0;
	}

	.ae-bulk {
		display: flex;
		gap: var(--admin-space-1);
	}

	.ae-btntext {
		border: 1px solid var(--admin-border);
		border-radius: var(--admin-radius-sm);
		background: var(--admin-bg);
		color: var(--admin-fg);
		padding: 0.25rem var(--admin-space-2);
		font-size: 0.85rem;
		cursor: pointer;
	}

	.ae-btntext:disabled {
		opacity: 0.4;
		cursor: not-allowed;
	}

	.ae-row {
		margin: 0;
		padding: var(--admin-space-2);
		border: 1px solid var(--admin-border);
		border-radius: var(--admin-radius-sm);
		display: grid;
		gap: var(--admin-space-2);
	}

	.ae-row:disabled {
		opacity: unset;
	}

	.ae-head {
		display: flex;
		align-items: center;
		gap: var(--admin-space-2);
	}

	.ae-title {
		font-weight: 600;
		font-size: 0.9rem;
	}

	.ae-tools {
		margin-inline-start: auto;
		display: flex;
		gap: var(--admin-space-1);
	}

	.ae-btn,
	.ae-toggle,
	.ae-drag-handle {
		border: 1px solid var(--admin-border);
		border-radius: var(--admin-radius-sm);
		background: var(--admin-bg);
		color: var(--admin-fg);
		width: 1.6rem;
		height: 1.6rem;
		line-height: 1;
		cursor: pointer;
	}

	.ae-drag-handle { cursor: grab; touch-action: none; }

	.ae-btn:disabled,
	.ae-toggle:disabled {
		opacity: 0.4;
		cursor: not-allowed;
	}

	.ae-btn-danger {
		border-color: #cf222e;
		color: #cf222e;
	}

	.ae-body {
		display: grid;
		gap: var(--admin-space-2);
		padding-inline-start: var(--admin-space-4);
		border-inline-start: 2px solid var(--admin-border);
	}

	.ae-add {
		padding: var(--admin-space-2) var(--admin-space-3);
		border: none;
		border-radius: var(--admin-radius-sm);
		background: var(--admin-accent);
		color: var(--admin-accent-fg);
		font-weight: 600;
		cursor: pointer;
	}

	.ae-add:disabled {
		opacity: 0.5;
		cursor: not-allowed;
	}

	.ae-footer {
		display: flex;
		align-items: center;
		gap: var(--admin-space-2);
	}

	.ae-hint {
		font-size: 0.8rem;
		color: var(--admin-fg-muted);
	}

	.ae-input {
		width: 100%;
		padding: var(--admin-space-2);
		border: 1px solid var(--admin-border);
		border-radius: var(--admin-radius-sm);
		background: var(--admin-bg);
		color: var(--admin-fg);
	}

	.ae-input:focus {
		outline: none;
		border-color: var(--admin-accent);
	}

	.ae-input:disabled {
		opacity: 0.6;
		cursor: not-allowed;
	}
</style>
