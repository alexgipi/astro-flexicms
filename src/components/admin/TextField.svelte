<script lang="ts">
	interface Props {
		value?: string;
		placeholder?: string;
		autoComplete?: string;
		disabled?: boolean;
		readonly?: boolean;
		maxLength?: number;
		rows?: number;
		kind?: 'text' | 'textarea';
		/** Tipo nativo del `<input type=...>` (por defecto `text`; `email`, `url`, etc.). */
		inputType?: string;
		/** Fuente monospace (code/json). */
		mono?: boolean;
		id?: string;
		/** Atributos numéricos nativos (para `type="number"`). */
		step?: string | number;
		min?: string | number;
		max?: string | number;
		required?: boolean;
		oninput?: (value: string) => void;
	}
	let {
		value = $bindable(''),
		placeholder = undefined,
		autoComplete = undefined,
		disabled = false,
		readonly = false,
		maxLength = undefined,
		rows = undefined,
		kind = 'text',
		inputType = 'text',
		mono = false,
		id = undefined,
		step = undefined,
		min = undefined,
		max = undefined,
		required = false,
		oninput = undefined,
	}: Props = $props();

	function handleInput(e: Event) {
		const target = e.currentTarget as HTMLInputElement | HTMLTextAreaElement;
		oninput?.(target.value);
	}
</script>

{#if kind === 'textarea'}
	<textarea
		id={id}
		class="tf-input {mono ? 'tf-mono' : ''}"
		bind:value
		rows={rows ?? 2}
		placeholder={placeholder}
		disabled={disabled}
		maxlength={maxLength}
		oninput={handleInput}
	></textarea>
{:else}
	<input
		id={id}
		class="tf-input {mono ? 'tf-mono' : ''}"
		type={inputType}
		bind:value
		placeholder={placeholder}
		autocomplete={autoComplete}
		disabled={disabled}
		readonly={readonly}
		maxlength={maxLength}
		step={step}
		min={min}
		max={max}
		required={required}
		oninput={handleInput}
	/>
{/if}

<style>
	.tf-input {
		width: 100%;
		padding: var(--admin-space-2);
		border: 1px solid var(--admin-border);
		border-radius: var(--admin-radius-sm);
		background: var(--admin-bg);
		color: var(--admin-fg);
	}

	.tf-mono {
		font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
		font-size: 0.9rem;
	}

	.tf-input:focus {
		outline: none;
		border-color: var(--admin-accent);
	}

	.tf-input:disabled,
	.tf-input[readonly] {
		opacity: 0.6;
		cursor: not-allowed;
	}
</style>