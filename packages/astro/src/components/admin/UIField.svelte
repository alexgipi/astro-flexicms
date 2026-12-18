<script lang="ts">
	import type { FormFieldMeta } from '@flexicms/core/admin/form-meta';
	import { sanitizeUiHtml } from '@flexicms/core/admin/ui-html';
	import { resolveUiFieldLink } from '@flexicms/core/admin/ui-link';
	import { formatFieldLabel, resolveConfiguredLabel } from '@flexicms/core/flexi/labels';
	import { getTranslation } from '../../svelte-i18n.svelte';

	interface Props {
		field: FormFieldMeta;
		data: Record<string, unknown>;
	}

	let { field, data }: Props = $props();
	const translation = getTranslation();
	const label = $derived(resolveConfiguredLabel(field.label, translation.i18n.language, translation.i18n.fallbackLanguage, formatFieldLabel(field.name)));

	const safeHtml = $derived(field.description ? sanitizeUiHtml(field.description) : '');
	const link = $derived(field.link ? resolveUiFieldLink(field.link, data) : null);
	let copied = $state(false);

	async function copyLink() {
		const href = link?.href;
		if (!href || typeof navigator === 'undefined' || !navigator.clipboard) return;
		try {
			await navigator.clipboard.writeText(href);
			copied = true;
		} catch {
			copied = false;
		}
	}

	const styleString = $derived(
		field.style
			? Object.entries(field.style)
					.map(([k, v]) => `${k}:${v}`)
					.join(';')
			: undefined,
	);
</script>

<div class="ui-field {field.className ?? ''}" style={styleString}>
	{#if label}
		<h4 class="ui-field-label">{label}</h4>
	{/if}
	{#if safeHtml}
		<div class="ui-field-content">
			{@html safeHtml}
		</div>
	{/if}
	{#if link}
		<div class="ui-field-link">
			<div class="ui-field-link-actions">
				<span>{link.label}</span>
				<button type="button" onclick={copyLink}>{copied ? 'Copiado' : 'Copiar enlace'}</button>
			</div>
			<a href={link.href} target="_blank" rel="noopener noreferrer">{link.href}</a>
		</div>
	{/if}
</div>

<style>
	.ui-field {
		padding: 14px 18px;
		background: var(--theme-elevation-50);
		border: 1px solid var(--theme-elevation-100);
		border-radius: 6px;
		margin-bottom: 16px;
	}

	.ui-field-label {
		margin: 0 0 8px 0;
		font-size: 0.95rem;
		font-weight: 600;
		color: var(--theme-elevation-900);
	}

	.ui-field-content {
		font-size: 0.875rem;
		line-height: 1.55;
		color: var(--theme-elevation-800);
	}

	.ui-field-content :global(p) {
		margin: 0 0 8px 0;
	}

	.ui-field-content :global(p:last-child) {
		margin-bottom: 0;
	}

	.ui-field-content :global(a) {
		color: var(--admin-accent);
		text-decoration: underline;
	}

	.ui-field-content :global(code) {
		background: var(--theme-elevation-100);
		padding: 2px 4px;
		border-radius: 4px;
		font-size: 0.8em;
	}

	.ui-field-link {
		margin-top: 8px;
		color: var(--admin-accent);
	}

	.ui-field-link-actions {
		display: flex;
		align-items: center;
		gap: 8px;
		margin-bottom: 4px;
	}

	.ui-field-link-actions button {
		border: 0;
		background: transparent;
		color: var(--admin-accent);
		cursor: pointer;
		text-decoration: underline;
	}

	.ui-field-link > a {
		color: var(--admin-accent);
		text-decoration: underline;
		overflow-wrap: anywhere;
	}
</style>
