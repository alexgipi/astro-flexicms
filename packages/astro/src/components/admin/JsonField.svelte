<script lang="ts">
	interface Props {
		value?: string;
		disabled?: boolean;
		id?: string;
		oninput?: (raw: string) => void;
	}
	let {
		value = $bindable(''),
		disabled = false,
		id = undefined,
		oninput = undefined,
	}: Props = $props();

	function format(raw: string): string {
		const text = raw.trim();
		if (text === '') return '';
		try {
			return JSON.stringify(JSON.parse(text), null, 2);
		} catch {
			return raw;
		}
	}

	function handleBlur() {
		if (value === undefined || value === null) return;
		const pretty = format(String(value));
		if (pretty !== value) value = pretty;
	}
</script>

<textarea
	id={id}
	class="jf-input"
	rows={8}
	spellcheck="false"
	placeholder={"{ }"}
	disabled={disabled}
	oninput={(e) => {
		const target = e.currentTarget as HTMLTextAreaElement;
		value = target.value;
		oninput?.(target.value);
	}}
	onblur={handleBlur}
	bind:value
></textarea>

<style>
	.jf-input {
		width: 100%;
		padding: var(--admin-space-2);
		border: 1px solid var(--admin-border);
		border-radius: var(--admin-radius-sm);
		background: var(--admin-bg);
		color: var(--admin-fg);
		font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
		font-size: 0.9rem;
		line-height: 1.4;
		white-space: pre;
	}

	.jf-input:focus {
		outline: none;
		border-color: var(--admin-accent);
	}

	.jf-input:disabled {
		opacity: 0.6;
		cursor: not-allowed;
	}
</style>