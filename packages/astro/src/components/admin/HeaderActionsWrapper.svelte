<script lang="ts">
	import { importMap } from '@flexicms/import-map';

	let {
		actions = undefined,
	}: {
		actions?: string | string[];
	} = $props();

	const actionComponents = $derived(
		Array.isArray(actions) ? actions : actions ? [actions] : [],
	);
</script>

<div class="header__actions-wrapper">
	{#each actionComponents as ref (ref)}
		<svelte:component this={(importMap as Record<string, any>)[ref]} />
	{/each}
</div>


<style>
    .header__actions-wrapper {
        align-items: center;
        gap: calc(var(--base) / 2);
        margin-right: var(--base);
        display: flex;
        position: relative;
    }
</style>
