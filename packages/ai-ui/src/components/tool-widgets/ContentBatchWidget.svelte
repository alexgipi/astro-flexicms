<script lang="ts">
	import { getToolPartName, type ChatToolPart } from '../../types';
	import {
		batchDisplayRows,
		documentAdminHref,
		pickDocumentColumns,
		type CollectionDisplayMeta,
		type DocumentDisplayLabel,
	} from '../../document-display';

	let { part }: { part: ChatToolPart } = $props();

	interface BatchOutput {
		created?: unknown[];
		updated?: unknown[];
		deleted?: unknown[];
		restored?: unknown[];
		failed?: { index?: number; error?: string };
		collection?: CollectionDisplayMeta;
		labels?: Record<string, DocumentDisplayLabel>;
	}

	const data = $derived.by((): BatchOutput => {
		const output = part.output;
		if (!output || typeof output !== 'object' || Array.isArray(output)) return {};
		return output as BatchOutput;
	});

	const kind = $derived.by((): 'created' | 'updated' | 'deleted' | 'restored' => {
		if (Array.isArray(data.created)) return 'created';
		if (Array.isArray(data.updated)) return 'updated';
		if (Array.isArray(data.deleted)) return 'deleted';
		if (Array.isArray(data.restored)) return 'restored';
		return 'created';
	});

	const rows = $derived.by((): Record<string, unknown>[] => {
		const raw = data[kind];
		if (!Array.isArray(raw)) return [];
		return batchDisplayRows(raw, data.labels, data.collection);
	});

	const columns = $derived(pickDocumentColumns(rows, data.collection));

	const title = $derived(
		getToolPartName(part) === 'content_emptyTrash'
			? 'Trash emptied'
			: kind === 'created'
				? 'Created'
				: kind === 'updated'
					? 'Updated'
					: kind === 'restored'
						? 'Restored'
						: 'Deleted',
	);

	function cell(value: unknown): string {
		if (value === null || value === undefined) return '—';
		if (typeof value === 'string') return value.length > 60 ? `${value.slice(0, 59)}…` : value;
		if (typeof value === 'number' || typeof value === 'boolean') return String(value);
		if (typeof value === 'object') {
			const label = (value as { title?: unknown; name?: unknown; id?: unknown }).title ??
				(value as { name?: unknown }).name ??
				(value as { id?: unknown }).id;
			if (typeof label === 'string' || typeof label === 'number') return String(label);
			try {
				const serialized = JSON.stringify(value);
				return serialized.length > 60 ? `${serialized.slice(0, 59)}…` : serialized;
			} catch {
				return '[object]';
			}
		}
		return String(value);
	}

	function rowHref(row: Record<string, unknown>): string | undefined {
		if (kind === 'deleted') return undefined;
		return documentAdminHref(data.collection?.slug, row.id);
	}
</script>

<div class="fc-widget fc-widget--batch">
	<div class="fc-widget__head">
		<span class="fc-widget__title">{title}</span>
		<span class="fc-widget__meta">
			{rows.length}{data.failed ? ` · failed at #${Number(data.failed.index ?? 0) + 1}` : ''}
		</span>
	</div>
	{#if data.failed?.error}
		<div class="fc-widget__failure">{data.failed.error}</div>
	{/if}
	{#if rows.length === 0}
		<div class="fc-widget__empty">No documents</div>
	{:else if columns.length === 0}
		<pre class="fc-widget__raw">{JSON.stringify(rows, null, 2)}</pre>
	{:else}
		<div class="fc-widget__table-wrap">
			<table class="fc-widget__table">
				<thead>
					<tr>
						{#each columns as column (column)}
							<th>{column}</th>
						{/each}
					</tr>
				</thead>
				<tbody>
					{#each rows.slice(0, 25) as row, index (index)}
						{@const href = rowHref(row)}
						<tr>
							{#each columns as column, columnIndex (column)}
								<td>
									{#if columnIndex === 0 && href}
										<a class="fc-widget__link" {href} target="_blank" rel="noopener noreferrer">
											{cell(row[column])}
										</a>
									{:else}
										{cell(row[column])}
									{/if}
								</td>
							{/each}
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
	.fc-widget__link { color: var(--fc-chat-link, var(--fc-chat-accent, #2c67c5)); text-decoration: none; font-weight: 600; }
	.fc-widget__link:hover { text-decoration: underline; }
	.fc-widget__raw { margin: 0; padding: 8px; overflow-x: auto; border: 1px solid var(--fc-chat-border, #ddd); border-radius: 10px; font-family: var(--fc-chat-mono-font, ui-monospace, monospace); font-size: 11px; }
</style>
