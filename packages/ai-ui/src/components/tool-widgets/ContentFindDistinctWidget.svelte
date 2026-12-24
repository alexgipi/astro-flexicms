<script lang="ts">
	import type { ChatToolPart } from '../../types';

	let { part }: { part: ChatToolPart } = $props();

	const data = $derived.by(() => {
		const output = part.output;
		if (!output || typeof output !== 'object' || Array.isArray(output)) {
			return { field: '', values: [] as unknown[] };
		}
		const record = output as { field?: unknown; values?: unknown };
		return {
			field: typeof record.field === 'string' ? record.field : '',
			values: Array.isArray(record.values) ? record.values : [],
		};
	});

	function display(value: unknown): string {
		if (value === null) return 'null';
		if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
			return String(value);
		}
		try {
			return JSON.stringify(value);
		} catch {
			return String(value);
		}
	}
</script>

<div class="fc-widget fc-widget--distinct">
	<div class="fc-widget__head">
		<span class="fc-widget__title">Distinct values{data.field ? ` · ${data.field}` : ''}</span>
		<span class="fc-widget__meta">{data.values.length}</span>
	</div>
	{#if data.values.length === 0}
		<div class="fc-widget__empty">No values</div>
	{:else}
		<div class="fc-widget__chips">
			{#each data.values.slice(0, 30) as value, index (index)}
				<span class="fc-widget__chip">{display(value)}</span>
			{/each}
		</div>
	{/if}
</div>

<style>
	.fc-widget { width: 100%; min-width: 0; font-size: 12px; line-height: 1.4; color: var(--fc-chat-assistant-bubble-fg, #1f2328); }
	.fc-widget__head { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 6px; }
	.fc-widget__title { font-weight: 600; }
	.fc-widget__meta { color: var(--fc-chat-muted, #59636e); font-size: 11px; }
	.fc-widget__empty { padding: 8px 10px; border: 1px solid var(--fc-chat-border, #ddd); border-radius: 10px; color: var(--fc-chat-muted, #59636e); background: var(--fc-chat-assistant-bubble-bg, #f6f8fa); }
	.fc-widget__chips { display: flex; flex-wrap: wrap; gap: 4px; }
	.fc-widget__chip { padding: 2px 8px; border: 1px solid var(--fc-chat-border, #ddd); border-radius: 999px; background: var(--fc-chat-assistant-bubble-bg, #f6f8fa); font-size: 11px; }
</style>
