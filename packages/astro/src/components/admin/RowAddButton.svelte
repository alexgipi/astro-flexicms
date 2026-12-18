<script lang="ts">
	let {
		label,
		disabled = false,
		onclick,
	}: {
		label: string;
		disabled?: boolean;
		onclick: () => void;
	} = $props();
</script>

<button type="button" class="row-add" {disabled} {onclick}>
	<span class="row-add__icon" aria-hidden="true">
		<svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1" stroke-linecap="square">
			<path d="M5.33333 9.99998H14.6667M9.99999 5.33331V14.6666" />
		</svg>
	</span>
	<span>{label}</span>
</button>

<style>
	.row-add {
		display: inline-flex;
		align-items: center;
		gap: calc(var(--base, 20px) * 0.4);
		margin: 0;
		padding: 0;
		border: 0;
		background: none;
		color: var(--theme-elevation-400, #9a9a9a);
		font-family: var(--font-body, system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif);
		font-size: 13px;
		font-weight: 600;
		line-height: 22px;
		cursor: pointer;
	}

	.row-add:hover:not(:disabled) {
		color: var(--theme-elevation-800, #2f2f2f);
	}

	.row-add:disabled {
		cursor: not-allowed;
	}

	.row-add__icon {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		flex: 0 0 auto;
		width: calc(var(--base, 20px) * 1.1);
		height: calc(var(--base, 20px) * 1.1);
		border: 1px solid currentColor;
		border-radius: 100%;
	}

	.row-add__icon svg {
		display: block;
		width: 20px;
		height: 20px;
	}
</style>
