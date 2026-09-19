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

<div class="rf-group {layout === 'vertical' ? 'rf-vertical' : 'rf-horizontal'}" role="radiogroup">
	{#each options as option, i (option.value)}
		<label class="rf-item">
			<input
				id={i === 0 ? id : undefined}
				type="radio"
				name={name}
				value={option.value}
				checked={value === option.value}
				disabled={disabled}
				required={required}
				onchange={handleChange}
			/>
			<span>{option.label}</span>
		</label>
	{/each}
</div>

<style>
	.rf-group {
		display: flex;
		gap: var(--admin-space-3);
	}

	.rf-vertical {
		flex-direction: column;
	}

	.rf-item {
		display: flex;
		align-items: center;
		gap: var(--admin-space-2);
		font-size: 0.9rem;
		cursor: pointer;
	}

	.rf-item input[type='radio'] {
		width: 1rem;
		height: 1rem;
	}

	.rf-item input[type='radio']:disabled {
		cursor: not-allowed;
	}
</style>