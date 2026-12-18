<script lang="ts">
	interface Props {
		value?: boolean;
		disabled?: boolean;
		id?: string;
		oninput?: (checked: boolean) => void;
	}

	let {
		value = false,
		disabled = false,
		id = undefined,
		oninput = undefined,
	}: Props = $props();
</script>

<span class="cb-box">
	<input
		{id}
		class="cb-input"
		type="checkbox"
		checked={Boolean(value)}
		{disabled}
		onchange={(e) => oninput?.((e.currentTarget as HTMLInputElement).checked)}
	/>
	<svg
		class="cb-icon"
		viewBox="0 0 20 20"
		xmlns="http://www.w3.org/2000/svg"
		aria-hidden="true"
	>
		<path
			d="M15.3333 6.00001L8.00001 13.3333L4.66667 10"
			fill="none"
			stroke="currentColor"
			stroke-width="2"
			stroke-linecap="square"
		></path>
	</svg>
</span>

<style>
	.cb-box {
		position: relative;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		flex-shrink: 0;
		width: 20px;
		height: 20px;
		border: 1px solid var(--theme-elevation-150);
		border-radius: 3px;
		background: var(--theme-input-bg);
		box-shadow: 0 2px 2px -1px rgba(0, 0, 0, 0.1);
		transition-property: border, box-shadow, background-color;
		transition-duration: 0.1s, 0.1s, 0.5s;
		transition-timing-function: cubic-bezier(0, 0.2, 0.2, 1);
	}

	.cb-box:hover {
		border-color: var(--theme-elevation-250);
	}

	.cb-box:focus-within {
		border-color: var(--theme-elevation-400);
	}

	.cb-box:has(.cb-input:disabled) {
		opacity: 0.6;
	}

	.cb-input {
		position: absolute;
		inset: 0;
		z-index: 1;
		width: 100%;
		height: 100%;
		margin: 0;
		padding: 0;
		opacity: 0;
		cursor: pointer;
	}

	.cb-input:disabled {
		cursor: not-allowed;
	}

	.cb-icon {
		position: absolute;
		top: 50%;
		left: 50%;
		width: 20px;
		height: 20px;
		transform: translate(-50%, -50%);
		color: var(--theme-elevation-800);
		opacity: 0;
		pointer-events: none;
		transition: opacity 0.1s cubic-bezier(0.645, 0.045, 0.355, 1);
	}

	.cb-input:checked + .cb-icon {
		opacity: 1;
	}
</style>
