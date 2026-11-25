<script lang="ts">
	import { importMap } from '@flexicms/import-map';

	let {
		header = undefined,
	}: {
		header?: string | string[];
	} = $props();

	const headerComponents = $derived(
		Array.isArray(header) ? header : header ? [header] : [],
	);
</script>

{#each headerComponents as ref (ref)}
	{@const HeaderComponent = (importMap as Record<string, any>)[ref]}
	{#if HeaderComponent}
		<HeaderComponent />
	{/if}
{/each}