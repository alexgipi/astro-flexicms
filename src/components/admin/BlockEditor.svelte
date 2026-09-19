<script lang="ts">
	import { rowKey } from '../../lib/admin/path';
	import { formatDraftValue } from '../../lib/admin/field-form';
	import { rehydrateFieldFunction, type SerializedFieldFunction } from '../../lib/flexi/client-field';
	import type { FormFieldMeta, FormBlocksMeta } from '../../lib/admin/form-meta';
	import FieldRenderer from './FieldRenderer.svelte';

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

	const plural = $derived(field.labels?.plural ?? field.label ?? 'bloques');
	const addLabel = $derived(`Añadir ${plural.toLowerCase()}`);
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
		for (const nested of block.fields) {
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

	function changeType(index: number, newSlug: string) {
		const source = rows[index];
		const block = blocks.find((b) => b.slug === newSlug);
		if (!block) return;
		const next: Record<string, unknown> = { _key: source._key, blockType: block.slug };
		if (!block.disableBlockName) {
			next.blockName = source.blockName === undefined ? '' : source.blockName;
		}
		for (const nested of block.fields) {
			next[nested.name] =
				source[nested.name] !== undefined ? source[nested.name] : blankBlock(block)[nested.name];
		}
		const copy = [...rows];
		copy[index] = next;
		commit(copy);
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

<div class="be" class:be-disabled={disabled}>
	{#each rows as row, i (row._key as string)}
		{@const block = findBlock(row.blockType)}
		<fieldset class="be-row" disabled={disabled}>
			<div class="be-head">
				<button
					type="button"
					class="be-toggle"
					aria-label={isCollapsed(row) ? 'Expandir' : 'Colapsar'}
					onclick={() => toggle(i)}
				>
					{isCollapsed(row) ? '▸' : '▾'}
				</button>
				<select
					class="be-type"
					value={String(row.blockType ?? '')}
					disabled={disabled}
					aria-label="Tipo de bloque"
					onchange={(e) => changeType(i, (e.currentTarget as HTMLSelectElement).value)}
				>
					{#each blocks as b}
						<option value={b.slug}>{b.label}</option>
					{/each}
				</select>
				<span class="be-title">{block?.label ?? String(row.blockType ?? 'bloque')}</span>
				<span class="be-tools">
					{#if sortable}
						<button
							type="button"
							class="be-btn"
							disabled={i === 0}
							aria-label="Subir"
							onclick={() => moveBlock(i, -1)}
						>↑</button>
						<button
							type="button"
							class="be-btn"
							disabled={i === rows.length - 1}
							aria-label="Bajar"
							onclick={() => moveBlock(i, 1)}
						>↓</button>
					{/if}
					<button
						type="button"
						class="be-btn"
						aria-label="Duplicar"
						onclick={() => duplicateBlock(i)}
					>⧉</button>
					<button
						type="button"
						class="be-btn be-btn-danger"
						disabled={rows.length <= minRows}
						aria-label="Eliminar"
						onclick={() => removeBlock(i)}
					>✕</button>
				</span>
			</div>
			{#if !isCollapsed(row)}
				<div class="be-body">
					{#if block && !block.disableBlockName}
						<input
							class="be-name"
							type="text"
							value={String(row.blockName ?? '')}
							placeholder="Nombre del bloque"
							disabled={disabled}
							oninput={(e) => handleRowInput(i, 'blockName', (e.currentTarget as HTMLInputElement).value)}
						/>
					{/if}
					{#each block?.fields ?? [] as nested (nested.name)}
						<FieldRenderer
							field={nested}
							path={`${path}.${i}.${nested.name}`}
							value={row[nested.name]}
							data={data}
							sibling={row}
							errors={errors}
							mode={mode}
							id={id}
							disabled={Boolean(disabled || nested.readOnly)}
							oninput={(nestedPath, nestedValue) => {
								const fieldName = nestedPath.split('.').pop() ?? nested.name;
								handleRowInput(i, fieldName, nestedValue);
								onvalidate(nestedPath, nested, nestedValue, row);
							}}
						/>
					{/each}
				</div>
			{/if}
		</fieldset>
	{/each}

	<div class="be-footer">
		<button
			type="button"
			class="be-add"
			disabled={maxRows !== undefined && rows.length >= maxRows || addable.length === 0}
			onclick={() => (drawerOpen = !drawerOpen)}
		>
			{addLabel}
		</button>
		{#if drawerOpen && addable.length > 0}
			<div class="be-drawer">
				{#each groups as g}
					{#if g.group === ''}
						{#each g.items as block}
							<button
								type="button"
								class="be-item"
								onclick={() => addBlock(block.slug)}
							>{block.label}</button>
						{/each}
					{:else}
						<div class="be-group">
							<span class="be-group-label">{g.group}</span>
							{#each g.items as block}
								<button
									type="button"
									class="be-item"
									onclick={() => addBlock(block.slug)}
								>{block.label}</button>
							{/each}
						</div>
					{/if}
				{/each}
			</div>
		{/if}
		{#if minRows > 0}
			<span class="be-hint">mínimo {minRows}</span>
		{/if}
		{#if maxRows !== undefined}
			<span class="be-hint">máximo {maxRows}</span>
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

	.be-type {
		border: 1px solid var(--admin-border);
		border-radius: var(--admin-radius-sm);
		background: var(--admin-bg);
		color: var(--admin-fg);
		padding: var(--admin-space-1) var(--admin-space-2);
		font-size: 0.85rem;
		max-width: 12rem;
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
	.be-toggle {
		border: 1px solid var(--admin-border);
		border-radius: var(--admin-radius-sm);
		background: var(--admin-bg);
		color: var(--admin-fg);
		width: 1.6rem;
		height: 1.6rem;
		line-height: 1;
		cursor: pointer;
	}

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
		padding: var(--admin-space-2);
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