<script lang="ts">
	/** Ejemplo de slot `Cell` (field-components R8): celda del List View. */
	let {
		cellData,
		rowData,
		field,
		collectionSlug,
		link,
		columnIndex,
	}: {
		cellData?: unknown;
		rowData?: Record<string, unknown>;
		field?: { name?: string };
		collectionSlug?: string;
		link?: string;
		columnIndex?: number;
	} = $props();
</script>

<span
	class="price-cell"
	data-id={String(rowData?.id ?? '')}
	data-slug={collectionSlug}
	data-link={link}
>
	<span class="price-cell__index">#{columnIndex ?? 0}</span>
	{cellData === null || cellData === undefined || cellData === '' ? '—' : `${cellData} ¢`}
</span>

<style>
	.price-cell {
		font-variant-numeric: tabular-nums;
	}

	.price-cell__index {
		margin-right: 0.35rem;
		opacity: 0.55;
		font-size: 0.75rem;
	}
</style>
