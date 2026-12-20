<script lang="ts">
	interface Props {
		items: string[];
	}

	let { items }: Props = $props();
</script>

<ul class="flexicms-error-list">
	{#each items as item}
		<li>{item}</li>
	{/each}
</ul>

<style>
	.flexicms-error-list {
		display: grid;
		gap: 2px;
		margin: 6px 0 0;
		padding: 0;
		list-style: none;
		text-align: left;
		color: inherit;
		font-size: 13px;
		line-height: 18px;
	}

	.flexicms-error-list li {
		display: flex;
		align-items: baseline;
		gap: 8px;
	}

	.flexicms-error-list li::before {
		content: '•';
		flex-shrink: 0;
		font-weight: 700;
	}
</style>
