<script lang="ts">
	interface Option {
		label: string;
		value: string;
	}

	interface Props {
		options: Option[];
		value?: string;
		name?: string;
		layout?: 'horizontal' | 'vertical';
		disabled?: boolean;
		required?: boolean;
		id?: string;
		oninput?: (value: string | undefined) => void;
	}
	let {
		options,
		value = $bindable(''),
		name = 'rf-field',
		layout = 'horizontal',
		disabled = false,
		required = false,
		id = undefined,
		oninput = undefined,
	}: Props = $props();

	function handleChange(e: Event) {
		const input = e.currentTarget as HTMLInputElement;
		value = input.value;
		oninput?.(input.value);
	}
</script>

<div
	class="rf-group {layout === 'vertical' ? 'rf-vertical' : 'rf-horizontal'}"
	class:rf-disabled={disabled}
	role="radiogroup"
>
	{#each options as option, i (option.value)}
		<label class="rf-item">
			<span class="rf-control">
				<input
					id={i === 0 ? id : undefined}
					class="rf-input"
					type="radio"
					name={name}
					value={option.value}
					checked={value === option.value}
					{disabled}
					{required}
					onchange={handleChange}
				/>
				<span class="rf-circle" aria-hidden="true"></span>
			</span>
			<span class="rf-label">{option.label}</span>
		</label>
	{/each}
</div>

<style>
	.rf-group {
		display: flex;
	}

	.rf-vertical {
		flex-direction: column;
		gap: 2px;
	}

	.rf-horizontal {
		flex-direction: row;
		flex-wrap: wrap;
		gap: 10px;
	}

	.rf-item {
		display: flex;
		align-items: center;
		min-height: 20px;
		font-size: 13px;
		line-height: 20px;
		color: var(--theme-elevation-1000);
		cursor: pointer;
	}

	.rf-control {
		position: relative;
		display: inline-flex;
		flex-shrink: 0;
		width: 20px;
		height: 20px;
	}

	.rf-input {
		position: absolute;
		inset: 0;
		z-index: 1;
		width: 100%;
		height: 100%;
		margin: 0;
		opacity: 0;
		cursor: pointer;
	}

	.rf-circle {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 20px;
		height: 20px;
		border: 1px solid var(--theme-elevation-150);
		border-radius: 50%;
		background: var(--theme-input-bg);
		box-shadow: 0 2px 2px -1px rgba(0, 0, 0, 0.1);
		transition-property: border, box-shadow, background-color;
		transition-duration: 0.1s, 0.1s, 0.5s;
		transition-timing-function: cubic-bezier(0, 0.2, 0.2, 1);
	}

	.rf-item:hover .rf-circle {
		border-color: var(--theme-elevation-250);
	}

	.rf-input:focus-visible + .rf-circle {
		border-color: var(--theme-elevation-400);
	}

	.rf-input:checked + .rf-circle::before {
		content: '';
		display: block;
		width: 10px;
		height: 10px;
		border-radius: 100%;
		background: var(--theme-elevation-800);
	}

	.rf-label {
		margin-left: 10px;
	}

	.rf-disabled .rf-item {
		opacity: 0.6;
		cursor: not-allowed;
	}

	.rf-disabled .rf-input {
		cursor: not-allowed;
	}
</style>
