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
		class="tf-input tf-textarea {mono ? 'tf-mono' : ''}"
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
		border: 1px solid var(--theme-elevation-150);
		border-radius: 3px;
		background: var(--theme-input-bg);
		width: 100%;
		color: var(--theme-elevation-800);
		appearance: none;
		padding: 8px 15px;
		font-size: 13px;
		line-height: 20px;
		transition-property: border, box-shadow, background-color;
		transition-duration: .1s, .1s, .5s;
		transition-timing-function: cubic-bezier(0, .2, .2, 1);
		box-shadow: 0 2px 2px -1px #0000001a;

		&:not(.tf-textarea) {
			height: 40px;
		}

		&:not(:disabled) {
			&:hover {
				box-shadow: 0 2px 2px -1px #0003;
				border-color: var(--theme-elevation-250);
			}

			&:focus, &:focus-within, &:active {
				border-color: var(--theme-elevation-400);
				outline: none;
			}
		}
	}

	.tf-textarea {
	    resize: vertical;
		min-height: 58px;
	}

	.tf-mono {
		font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
		font-size: 0.9rem;
	}

	.tf-input:disabled,
	.tf-input[readonly] {
		opacity: 0.6;
		cursor: not-allowed;
	}
</style>
