<script lang="ts">
	interface Option {
		label: string;
		value: string;
	}

	interface Props {
		options: Option[];
		value?: string | string[];
		multiple?: boolean;
		placeholder?: string;
		isClearable?: boolean;
		disabled?: boolean;
		required?: boolean;
		id?: string;
		oninput?: (value: string | string[] | null) => void;
	}
	let {
		options,
		value = $bindable(''),
		multiple = false,
		placeholder,
		isClearable = false,
		disabled = false,
		required = false,
		id = undefined,
		oninput = undefined,
	}: Props = $props();

	function handleChange(e: Event) {
		const select = e.currentTarget as HTMLSelectElement;
		if (multiple) {
			const selected = Array.from(select.selectedOptions).map((o) => o.value);
			value = selected;
			oninput?.(selected);
			return;
		}
		const v = select.value;
		value = v;
		oninput?.(v === '' ? null : v);
	}
const singleValueMissing = !multiple && !options.some((o) => o.value === value);
</script>

<select
	id={id}
	class="sf-select"
	multiple={multiple}
	disabled={disabled}
	required={required}
	onchange={handleChange}
>
	{#if !multiple && (isClearable || placeholder || singleValueMissing)}
		<option value="">{placeholder ?? 'Selecciona…'}</option>
	{/if}
	{#each options as option (option.value)}
		<option
			value={option.value}
			selected={Array.isArray(value) ? value.includes(option.value) : value === option.value}
		>
			{option.label}
		</option>
	{/each}
</select>

<style>
	.sf-select {
		width: 100%;
		padding: var(--admin-space-2);
		border: 1px solid var(--admin-border);
		border-radius: var(--admin-radius-sm);
		background: var(--admin-bg);
		color: var(--admin-fg);
		min-height: 2.4rem;
	}

	.sf-select:focus {
		outline: none;
		border-color: var(--admin-accent);
	}

	.sf-select:disabled {
		opacity: 0.6;
		cursor: not-allowed;
	}
</style>