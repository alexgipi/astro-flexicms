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
	const cents = $derived(typeof cellData === 'number' ? cellData : Number(cellData ?? 0));
	const formatted = $derived(
		cellData === null || cellData === undefined || cellData === '' || Number.isNaN(cents)
			? '—'
			: new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' }).format(cents / 100),
	);
</script>

<span
	class="price-cell"
	data-id={String(rowData?.id ?? '')}
	data-slug={collectionSlug}
	data-link={link}
	data-field={field?.name}
	data-column-index={columnIndex}
	title={link}
>
	{formatted}
</span>

<style>
	.price-cell {
		font-variant-numeric: tabular-nums;
	}
</style>
