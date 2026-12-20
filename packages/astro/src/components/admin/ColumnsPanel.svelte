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
		onreorder: (columns: ColumnDef[]) => void;
		id?: string;
	}

	let { columns, ontoggle, onreorder, id = undefined }: Props = $props();

	function onSortEnd(event: SortableEvent) {
		const { oldIndex, newIndex } = sortableIndexes(event);
		if (oldIndex === undefined || newIndex === undefined || oldIndex === newIndex) return;
		onreorder(moveSortableItem(columns, oldIndex, newIndex));
	}
</script>

<div class="columns-panel" {id}>
	<div class="columns-panel__inner">
		<div
			class="columns-panel__selector"
			use:sortableList={{
				draggable: '.columns-pill',
				handle: '.columns-pill',
				onEnd: onSortEnd,
			}}
		>
			{#each columns as col (col.name)}
				<button
					type="button"
					class="columns-pill"
					class:columns-pill--selected={col.visible}
					aria-pressed={col.visible}
					onclick={() => ontoggle(col.name)}
				>
					<span class="columns-pill__icon">
						{#if col.visible}
							<svg viewBox="0 0 20 20" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><path class="stroke" d="M14 6L6 14M6 6L14 14" stroke-linecap="square"></path></svg>
						{:else}
							<svg viewBox="0 0 20 20" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><path class="stroke" d="M5.33333 9.99998H14.6667M9.99999 5.33331V14.6666" stroke-linecap="square"></path></svg>
						{/if}
					</span>
					<span class="columns-pill__label">{resolveConfiguredLabel(col.label, translation.i18n.language, translation.i18n.fallbackLanguage, col.name)}</span>
				</button>
			{/each}
		</div>
	</div>
</div>

<style>
	.columns-panel {
		overflow: hidden;
	}

	.columns-panel__inner {
		padding: 0 0 20px;
	}

	.columns-panel__selector {
		display: flex;
		flex-wrap: wrap;
		gap: 10px;
		padding: 20px;
		background: var(--theme-elevation-50);
	}

	.columns-pill {
		display: flex;
		align-items: center;
		height: 24px;
		padding: 0 8px 0 2px;
		border: 0;
		border-radius: 3px;
		background: transparent;
		color: var(--theme-elevation-800);
		font: inherit;
		font-size: 13px;
		font-weight: 400;
		line-height: 24px;
		box-shadow: 0 0 0 1px var(--theme-elevation-150);
		cursor: grab;
	}

	.columns-pill--selected {
		background: var(--theme-elevation-0);
		box-shadow: 0 0 1px 1px var(--theme-elevation-150), 0 2px 4px -2px rgb(0 0 0 / 10%);
	}

	.columns-pill:active {
		cursor: grabbing;
	}

	.columns-pill:focus-visible {
		outline: 2px solid var(--admin-accent);
		outline-offset: 2px;
	}

	.columns-pill__icon {
		display: block;
		flex: 0 0 18px;
		width: 18px;
		height: 18px;
	}

	.columns-pill__icon svg {
		display: block;
		width: 18px;
		height: 18px;
	}

	.columns-pill__label {
		display: block;
		font-size: 13px;
		font-weight: 400;
		line-height: 24px;
	}

	.columns-pill .stroke {
		fill: none;
		stroke: currentColor;
		stroke-width: 1px;
	}
</style>
