<script lang="ts">
	import type { ChatToolPart } from '@flexicms/ai-ui';

	let { part }: { part: ChatToolPart } = $props();

	interface VariantRow {
		id: string;
		title: string;
	}

	interface VariantsOutput {
		created?: unknown;
		skipped?: unknown;
		variants?: unknown;
		failed?: { index?: unknown; error?: unknown };
	}

	const data = $derived.by((): VariantsOutput => {
		const output = part.output;
		if (!output || typeof output !== 'object' || Array.isArray(output)) return {};
		return output as VariantsOutput;
	});

	const rows = $derived.by((): VariantRow[] => {
		if (!Array.isArray(data.variants)) return [];
		return data.variants.map((entry) => {
			if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
				return { id: String(entry ?? ''), title: '' };
			}
			const record = entry as Record<string, unknown>;
			return {
				id: String(record.id ?? ''),
				title: typeof record.title === 'string' ? record.title : '',
			};
		});
	});

	const created = $derived(typeof data.created === 'number' ? data.created : rows.length);
	const skipped = $derived(typeof data.skipped === 'number' ? data.skipped : 0);
	const failedError = $derived.by(() => {
		const failed = data.failed;
		if (!failed || typeof failed !== 'object') return '';
		return typeof failed.error === 'string' ? failed.error : '';
	});
</script>

<div class="fc-widget fc-widget--product-variants">
	<div class="fc-widget__head">
		<span class="fc-widget__title">Variants generated</span>
		<span class="fc-widget__meta">
			{created} created{skipped > 0 ? ` · ${skipped} skipped` : ''}
		</span>
	</div>
	{#if failedError}
		<div class="fc-widget__failure">{failedError}</div>
	{/if}
	{#if rows.length === 0}
		<div class="fc-widget__empty">
			{skipped > 0 ? 'All combinations already existed' : 'No variants created'}
		</div>
	{:else}
		<div class="fc-widget__table-wrap">
			<table class="fc-widget__table">
				<thead>
					<tr>
						<th>Variant</th>
						<th>ID</th>
					</tr>
				</thead>
				<tbody>
					{#each rows.slice(0, 25) as row, index (row.id || index)}
						<tr>
							<td>{row.title || '—'}</td>
							<td class="fc-widget__mono">{row.id}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	{/if}
</div>

<style>
	.fc-widget { width: 100%; min-width: 0; font-size: 12px; line-height: 1.4; color: var(--fc-chat-assistant-bubble-fg, #1f2328); }
	.fc-widget__head { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 6px; }
	.fc-widget__title { font-weight: 600; }
	.fc-widget__meta { color: var(--fc-chat-muted, #59636e); font-size: 11px; }
	.fc-widget__failure { margin-bottom: 6px; padding: 6px 8px; border: 1px solid var(--fc-chat-error, #d1242f); border-radius: 8px; color: var(--fc-chat-error, #d1242f); font-size: 11px; }
	.fc-widget__empty { padding: 8px 10px; border: 1px solid var(--fc-chat-border, #ddd); border-radius: 10px; color: var(--fc-chat-muted, #59636e); background: var(--fc-chat-assistant-bubble-bg, #f6f8fa); }
	.fc-widget__table-wrap { overflow-x: auto; border: 1px solid var(--fc-chat-border, #ddd); border-radius: 10px; background: var(--fc-chat-assistant-bubble-bg, #f6f8fa); }
	.fc-widget__table { width: 100%; border-collapse: collapse; font-size: 11px; }
	.fc-widget__table th, .fc-widget__table td { padding: 5px 8px; border-bottom: 1px solid var(--fc-chat-border, #ddd); text-align: start; white-space: nowrap; }
	.fc-widget__table th { color: var(--fc-chat-muted, #59636e); font-size: 10px; font-weight: 600; text-transform: uppercase; }
	.fc-widget__table tbody tr:last-child td { border-bottom: none; }
	.fc-widget__mono { font-family: var(--fc-chat-mono-font, ui-monospace, monospace); font-size: 10px; color: var(--fc-chat-muted, #59636e); }
</style>
