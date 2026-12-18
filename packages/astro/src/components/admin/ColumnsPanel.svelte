<script lang="ts">
	import { moveSortableItem, sortableIndexes, sortableList, type SortableEvent } from '@flexicms/core/admin/sortable';
	import { resolveConfiguredLabel } from '@flexicms/core/flexi/labels';
	import type { ConfiguredLabel } from '@flexicms/core/flexi/types';
	import { getTranslation } from '../../svelte-i18n.svelte';
	const translation = getTranslation();

	interface ColumnDef {
		name: string;
		label: ConfiguredLabel;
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

	<ul
		class="admin-columns-list"
		use:sortableList={{ handle: '.admin-columns-grip', onEnd: onSortEnd }}
	>
		{#each columns as col, index (col.name)}
			<li class="admin-columns-item">
				<span class="admin-columns-grip">⠿</span>
				<label class="admin-columns-toggle">
					<input type="checkbox" checked={col.visible} onchange={() => ontoggle(col.name)} />
					<span class="admin-columns-label">{resolveConfiguredLabel(col.label, translation.i18n.language, translation.i18n.fallbackLanguage, col.name)}</span>
				</label>
			</li>
		{/each}
	</ul>
</div>

<style>
	.admin-columns-panel {
		padding: 20px;
		background: var(--theme-elevation-50);
	}

	.admin-columns-list {
		display: flex;
		flex-wrap: wrap;
		gap: 10px;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.admin-columns-item {
    	display: flex;
        align-items: center;
        gap: 4px;
        padding: 2px 8px 2px 6px;
        border: 1px solid transparent;
        border-radius: 3px;
        background: var(--admin-bg);
        cursor: grab;
        font-size: 13px;
        box-shadow: 0 0 0 1px var(--theme-elevation-150);

        input {
            accent-color: var(--admin-accent);
        }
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
		gap: 4px;
		flex: 1;
		min-width: 0;
	}

	.admin-columns-label {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		line-height: 20px;
	}
</style>
