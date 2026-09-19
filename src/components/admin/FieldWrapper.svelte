<script lang="ts">
	interface Props {
		label: string;
		required?: boolean;
		readOnlyHint?: boolean;
		uniqueHint?: boolean;
		description?: string;
		error?: string;
		/** Layout del control en la misma línea que el label (checkbox). */
		inline?: boolean;
		/** `for` del `<label>`: id del control al que enfocar. */
		htmlFor?: string;
		/** Oculta el label exterior (el editor anidado lo pinta, p.ej. `array`/`group`). */
		hideLabel?: boolean;
	}
	let {
		label,
		required = false,
		readOnlyHint = false,
		uniqueHint = false,
		description,
		error,
		inline = false,
		htmlFor = undefined,
		hideLabel = false,
	}: Props = $props();
</script>

<div class="fw">
	{#if inline}
		<div class="fw-row">
			<slot />
			{#if !hideLabel}
				<label class="fw-label" for={htmlFor}>
					{label}
					{#if required}<span class="fw-required">*</span>{/if}
					{#if readOnlyHint}<span class="fw-hint">solo lectura</span>{/if}
				</label>
			{/if}
		</div>
	{:else}
		{#if !hideLabel}
			<label class="fw-label" for={htmlFor}>
				{label}
				{#if required}<span class="fw-required">*</span>{/if}
				{#if readOnlyHint}<span class="fw-hint">solo lectura</span>{/if}
			</label>
		{/if}
	{/if}
	{#if description}<span class="fw-description">{description}</span>{/if}
	{#if !inline}<slot />{/if}
	{#if error}<span class="fw-error">{error}</span>{/if}
	{#if uniqueHint}<span class="fw-hint">debe ser único</span>{/if}
</div>

<style>
	.fw {
		display: grid;
		gap: var(--admin-space-1);
	}

	.fw-row {
		display: flex;
		align-items: center;
		gap: var(--admin-space-2);
	}

	.fw-label {
		display: flex;
		align-items: center;
		gap: var(--admin-space-2);
		font-weight: 600;
		font-size: 0.9rem;
	}

	.fw-required {
		color: #cf222e;
	}

	.fw-hint {
		font-weight: 400;
		font-size: 0.8rem;
		color: var(--admin-fg-muted);
	}

	.fw-description {
		font-size: 0.8rem;
		color: var(--admin-fg-muted);
	}

	.fw-error {
		font-size: 0.85rem;
		color: #cf222e;
	}
</style>