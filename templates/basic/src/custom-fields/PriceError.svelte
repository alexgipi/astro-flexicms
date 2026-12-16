<script lang="ts">
	/** Ejemplo de slot `Error` (field-components R10): presentación sin mutar el form. */
	let {
		error,
		path,
		field,
	}: {
		error?: string;
		path?: string;
		field?: { name?: string };
	} = $props();
</script>

<span class="price-error" data-path={path} data-field={field?.name}>
	⚠ {error}
</span>

<style>
	.price-error {
		color: #cf222e;
		font-size: 0.85rem;
	}
</style>
