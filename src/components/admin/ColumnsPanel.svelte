<script lang="ts">
	import { moveSortableItem, sortableIndexes, sortableList, type SortableEvent } from '../../lib/admin/sortable';

	interface ColumnDef {
		name: string;
		label: string;
		visible: boolean;
	}

	interface Props {
		columns: ColumnDef[];
		ontoggle: (name: string) => void;
		onmove: (index: number, delta: number) => void;
		onreorder: (columns: ColumnDef[]) => void;
	}

	let { columns, ontoggle, onmove, onreorder }: Props = $props();

	function onSortEnd(event: SortableEvent) {
		const { oldIndex, newIndex } = sortableIndexes(event);
		if (oldIndex === undefined || newIndex === undefined || oldIndex === newIndex) return;
		onreorder(moveSortableItem(columns, oldIndex, newIndex));
	}
</script>

<div class="admin-columns-panel">
	<p class="admin-columns-hint">Arrastra para reordenar o usa las flechas.</p>
	<ul
		class="admin-columns-list"
		use:sortableList={{ handle: '.admin-columns-grip', onEnd: onSortEnd }}
	>
		{#each columns as col, index (col.name)}
			<li class="admin-columns-item">
				<span class="admin-columns-grip">⠿</span>
				<label class="admin-columns-toggle">
					<input type="checkbox" checked={col.visible} onchange={() => ontoggle(col.name)} />
					<span class="admin-columns-label">{col.label}</span>
				</label>
				<span class="admin-columns-arrows">
					<button
						type="button"
						disabled={index === 0}
						onclick={() => onmove(index, -1)}
						aria-label={`Subir ${col.label}`}
					>
						↑
					</button>
					<button
						type="button"
						disabled={index === columns.length - 1}
						onclick={() => onmove(index, 1)}
						aria-label={`Bajar ${col.label}`}
					>
						↓
					</button>
				</span>
			</li>
		{/each}
	</ul>
</div>

<style>
	.admin-columns-panel {
		max-width: 32rem;
		margin-block-end: var(--admin-space-3);
		padding: var(--admin-space-3);
		border: 1px solid var(--admin-border);
		border-radius: var(--admin-radius-md);
		background: var(--admin-bg-subtle);
	}

	.admin-columns-hint {
		margin: 0 0 var(--admin-space-2);
		font-size: 0.85rem;
		color: var(--admin-fg-muted);
	}

	.admin-columns-list {
		display: grid;
		gap: var(--admin-space-1);
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.admin-columns-item {
		display: flex;
		align-items: center;
		gap: var(--admin-space-2);
		padding: var(--admin-space-1) var(--admin-space-2);
		border: 1px solid transparent;
		border-radius: var(--admin-radius-sm);
		background: var(--admin-bg);
		cursor: grab;
	}

	.admin-columns-grip {
		color: var(--admin-fg-muted);
		font-size: 0.9rem;
		cursor: grab;
		touch-action: none;
	}

	.admin-columns-toggle {
		display: flex;
		align-items: center;
		gap: var(--admin-space-2);
		flex: 1;
		min-width: 0;
	}

	.admin-columns-label {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.admin-columns-arrows {
		display: inline-flex;
		gap: var(--admin-space-1);
	}

	.admin-columns-arrows button {
		min-width: 1.5rem;
		padding: var(--admin-space-1);
		border: 1px solid var(--admin-border);
		border-radius: var(--admin-radius-sm);
		background: var(--admin-bg);
		color: var(--admin-fg);
		cursor: pointer;
	}

	.admin-columns-arrows button:hover:not(:disabled) {
		border-color: var(--admin-accent);
		color: var(--admin-accent);
	}

	.admin-columns-arrows button:disabled {
		opacity: 0.4;
		cursor: default;
	}
</style>
