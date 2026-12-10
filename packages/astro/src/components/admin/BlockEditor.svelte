<script lang="ts">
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

	const rows = $derived(
		value.map((row) => (typeof row._key === 'string' ? row : { ...row, _key: rowKey() })),
	);
	const collapsed = $state<Record<string, boolean>>({});
	let drawerOpen = $state(false);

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

	function addBlock(slug: string) {
		if (maxRows !== undefined && rows.length >= maxRows) return;
		const block = blocks.find((b) => b.slug === slug);
		if (!block) return;
		commit([...rows, blankBlock(block)]);
		drawerOpen = false;
	}

	function removeBlock(index: number) {
		if (rows.length <= minRows) return;
		commit(rows.filter((_, i) => i !== index));
	}

	function duplicateBlock(index: number) {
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

	function moveBlock(index: number, dir: -1 | 1) {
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
</script>

<div
	class="be"
	class:be-disabled={disabled}
	use:sortableList={{
		disabled: disabled || !sortable,
		draggable: '.be-row',
		handle: '.be-drag-handle',
		onEnd: onSortEnd,
	}}
>
	{#each rows as row, i (row._key as string)}
		{@const block = findBlock(row.blockType)}
		<fieldset class="be-row" disabled={disabled}>
			<div class="be-head">
				<button
					type="button"
					class="be-toggle"
					aria-label={isCollapsed(row) ? t('fields.expand') : t('fields.collapse')}
					onclick={() => toggle(i)}
				>
					{isCollapsed(row) ? '▸' : '▾'}
				</button>
				{#if sortable}
					<button type="button" class="be-drag-handle" disabled={disabled} aria-label={t('fields.dragBlock')} title={t('fields.dragToReorder')}>⠿</button>
				{/if}
				<span class="be-title">{block ? resolveConfiguredLabel(block.label, translation.i18n.language, translation.i18n.fallbackLanguage, block.slug) : String(row.blockType ?? 'bloque')}</span>
				{#if block && !block.disableBlockName}
					<input
						class="be-name"
						type="text"
						value={String(row.blockName ?? '')}
						placeholder={t('fields.blockName')}
						disabled={disabled}
						oninput={(e) => handleRowInput(i, 'blockName', (e.currentTarget as HTMLInputElement).value)}
					/>
				{/if}
				<span class="be-tools">
					{#if sortable}
						<button
							type="button"
							class="be-btn"
							disabled={i === 0}
							aria-label={t('fields.moveUp')}
							onclick={() => moveBlock(i, -1)}
						>↑</button>
						<button
							type="button"
							class="be-btn"
							disabled={i === rows.length - 1}
							aria-label={t('fields.moveDown')}
							onclick={() => moveBlock(i, 1)}
						>↓</button>
					{/if}
					<button
						type="button"
						class="be-btn"
						aria-label={t('fields.duplicate')}
						onclick={() => duplicateBlock(i)}
					>⧉</button>
					<button
						type="button"
						class="be-btn be-btn-danger"
						disabled={rows.length <= minRows}
						aria-label={t('fields.delete')}
						onclick={() => removeBlock(i)}
					>✕</button>
				</span>
			</div>
			{#if !isCollapsed(row)}
				<div class="be-body">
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
				</div>
			{/if}
		</fieldset>
	{/each}

	<div class="be-footer">
		<div class="be-footer-row">
			<button
				type="button"
				class="be-add"
				disabled={maxRows !== undefined && rows.length >= maxRows || addable.length === 0}
				onclick={() => (drawerOpen = !drawerOpen)}
			>
				{addLabel}
			</button>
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
		display: grid;
		gap: var(--admin-space-2);
		position: relative;
	}

	.be-row {
		margin: 0;
		padding: var(--admin-space-2);
		border: 1px solid var(--admin-border);
		border-radius: var(--admin-radius-sm);
		display: grid;
		gap: var(--admin-space-2);
	}

	.be-row:disabled {
		opacity: unset;
	}

	.be-head {
		display: flex;
		align-items: center;
		gap: var(--admin-space-2);
	}

	.be-title {
		font-weight: 600;
		font-size: 0.9rem;
	}

	.be-tools {
		margin-inline-start: auto;
		display: flex;
		gap: var(--admin-space-1);
	}

	.be-btn,
	.be-toggle,
	.be-drag-handle {
		border: 1px solid var(--admin-border);
		border-radius: var(--admin-radius-sm);
		background: var(--admin-bg);
		color: var(--admin-fg);
		width: 1.6rem;
		height: 1.6rem;
		line-height: 1;
		cursor: pointer;
	}

	.be-drag-handle { cursor: grab; touch-action: none; }

	.be-btn:disabled,
	.be-toggle:disabled {
		opacity: 0.4;
		cursor: not-allowed;
	}

	.be-btn-danger {
		border-color: #cf222e;
		color: #cf222e;
	}

	.be-body {
		display: grid;
		gap: var(--admin-space-2);
		padding-inline-start: var(--admin-space-4);
		border-inline-start: 2px solid var(--admin-border);
	}

	.be-name {
		flex: 1 1 auto;
		field-sizing: content;
		min-width: 10ch;
		max-width: 20rem;
		padding: 0.15rem var(--admin-space-2);
		font-size: 0.9rem;
		border: 1px solid var(--admin-border);
		border-radius: var(--admin-radius-sm);
		background: var(--admin-bg);
		color: var(--admin-fg);
	}

	.be-name:focus {
		outline: none;
		border-color: var(--admin-accent);
	}

	.be-add {
		padding: var(--admin-space-2) var(--admin-space-3);
		border: none;
		border-radius: var(--admin-radius-sm);
		background: var(--admin-accent);
		color: var(--admin-accent-fg);
		font-weight: 600;
		cursor: pointer;
	}

	.be-add:disabled {
		opacity: 0.5;
		cursor: not-allowed;
	}

	.be-footer {
		display: flex;
		align-items: flex-start;
		flex-direction: column;
		gap: var(--admin-space-2);
	}

	.be-footer-row {
		display: flex;
		align-items: center;
		gap: var(--admin-space-2);
	}

	.be-drawer {
		display: grid;
		gap: var(--admin-space-1);
		background: var(--admin-bg);
		border: 1px solid var(--admin-border);
		border-radius: var(--admin-radius-sm);
		padding: var(--admin-space-2);
		min-width: 14rem;
		box-shadow: 0 4px 12px rgb(0 0 0 / 0.15);
	}

	.be-group {
		display: grid;
		gap: var(--admin-space-1);
	}

	.be-group-label {
		font-size: 0.75rem;
		font-weight: 600;
		color: var(--admin-fg-muted);
	}

	.be-item {
		border: 1px solid var(--admin-border);
		border-radius: var(--admin-radius-sm);
		background: var(--admin-bg);
		color: var(--admin-fg);
		padding: var(--admin-space-2);
		text-align: start;
		cursor: pointer;
	}

	.be-item:hover {
		border-color: var(--admin-accent);
	}

	.be-hint {
		font-size: 0.8rem;
		color: var(--admin-fg-muted);
	}
</style>
