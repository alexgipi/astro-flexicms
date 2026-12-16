<script lang="ts">
	/** Ejemplo de slot `Label` (field-components R9): solo rama estándar. */
	let {
		label,
		required = false,
		htmlFor,
	}: {
		label?: string;
		required?: boolean;
		htmlFor?: string;
	} = $props();
</script>

<label class="price-label" for={htmlFor}>
	{label}
	{#if required}<span aria-hidden="true"> *</span>{/if}
</label>

<style>
	.price-label {
		font-weight: 600;
	}
</style>
