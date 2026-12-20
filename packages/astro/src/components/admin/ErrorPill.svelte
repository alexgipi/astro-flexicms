<script lang="ts">
	import { getTranslation } from '../../svelte-i18n.svelte';
	const translation = getTranslation();

	interface Props {
		count: number;
		/** Badge circular compacto (solo el número), p. ej. en tabs. */
		circular?: boolean;
	}

	let { count, circular = false }: Props = $props();
</script>

{#if count > 0}
	<span
		class="error-pill"
		class:error-pill--fixed-width={circular}
		title={translation.t('validation.errorsCount', { count })}
	>
		{#if circular}
			{count}
		{:else}
			{translation.t('validation.errorsCount', { count })}
		{/if}
	</span>
{/if}

<style>
	.error-pill {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		flex-shrink: 0;
		align-self: center;
		box-sizing: border-box;
		height: 18px;
		padding: 0 5px;
		border: 0;
		border-radius: var(--style-radius-l, 8px);
		background: var(--theme-error-300);
		color: var(--theme-error-950);
		font-family: var(--font-body, system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif);
		font-size: 11px;
		font-weight: 500;
		line-height: 18px;
		letter-spacing: 0.5px;
		white-space: nowrap;
	}

	.error-pill--fixed-width {
		position: relative;
		width: 18px;
		padding: 0;
		border-radius: 50%;
	}
</style>
