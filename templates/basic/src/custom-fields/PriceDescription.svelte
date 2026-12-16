<script lang="ts">
	/** Ejemplo de slot `Description` (field-components R11): precedencia sobre `admin.description`. */
	let {
		field,
		path,
		value,
		data,
		sibling,
		mode,
	}: {
		field?: { name?: string };
		path?: string;
		value?: unknown;
		data?: Record<string, unknown>;
		sibling?: Record<string, unknown>;
		mode?: string;
	} = $props();
	const cents = $derived(typeof value === 'number' ? value : Number(value ?? 0));
</script>

<span
	class="price-description"
	data-mode={mode}
	data-path={path}
	data-enabled={String(Boolean(sibling?.priceInEUREnabled))}
	data-has-data={String(Boolean(data))}
>
	Descripción custom: {cents} ¢ en {field?.name ?? path ?? 'campo'}
</span>

<style>
	.price-description {
		display: block;
		font-size: 0.8rem;
		color: #57606a;
	}
</style>
