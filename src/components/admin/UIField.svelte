<script lang="ts">
	import type { FormFieldMeta } from '../../lib/admin/form-meta';
	import { sanitizeUiHtml } from '../../lib/admin/ui-html';

	interface Props {
		field: FormFieldMeta;
	}

	let { field }: Props = $props();

	const safeHtml = $derived(field.description ? sanitizeUiHtml(field.description) : '');

	const styleString = $derived(
		field.style
			? Object.entries(field.style)
					.map(([k, v]) => `${k}:${v}`)
					.join(';')
			: undefined,
	);
</script>

<div class="ui-field {field.className ?? ''}" style={styleString}>
	{#if field.label}
		<h4 class="ui-field-label">{field.label}</h4>
	{/if}
	{#if safeHtml}
		<div class="ui-field-content">
			{@html safeHtml}
		</div>
	{/if}
</div>

<style>
	.ui-field {
		padding: 14px 18px;
		background: #f8fafc;
		border: 1px solid #e2e8f0;
		border-radius: 6px;
		margin-bottom: 16px;
	}

	.ui-field-label {
		margin: 0 0 8px 0;
		font-size: 0.95rem;
		font-weight: 600;
		color: #0f172a;
	}

	.ui-field-content {
		font-size: 0.875rem;
		line-height: 1.55;
		color: #334155;
	}

	.ui-field-content :global(p) {
		margin: 0 0 8px 0;
	}

	.ui-field-content :global(p:last-child) {
		margin-bottom: 0;
	}

	.ui-field-content :global(a) {
		color: #2563eb;
		text-decoration: underline;
	}

	.ui-field-content :global(code) {
		background: #e2e8f0;
		padding: 2px 4px;
		border-radius: 4px;
		font-size: 0.8em;
	}
</style>
