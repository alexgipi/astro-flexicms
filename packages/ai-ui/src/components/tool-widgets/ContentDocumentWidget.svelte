<script lang="ts">
	import type { ChatToolPart } from '../../types';

	let { part, title = 'Document' }: { part: ChatToolPart; title?: string } = $props();

	const entries = $derived.by(() => {
		const output = part.output;
		if (!output || typeof output !== 'object' || Array.isArray(output)) {
			return [];
		}
		return Object.entries(output as Record<string, unknown>).slice(0, 12);
	});

	function compact(value: unknown): string {
		if (value === null) return '—';
		if (value === undefined) return '';
		if (typeof value === 'string') return value.length > 120 ? `${value.slice(0, 119)}…` : value;
		if (typeof value === 'number' || typeof value === 'boolean') return String(value);
		try {
			const serialized = JSON.stringify(value);
			return serialized.length > 120 ? `${serialized.slice(0, 119)}…` : serialized;
		} catch {
			return String(value);
		}
	}

	const isNull = $derived(part.output === null || part.output === undefined);
</script>

<div class="fc-widget fc-widget--document">
	<div class="fc-widget__head">
		<span class="fc-widget__title">{title}</span>
	</div>
	{#if isNull}
		<div class="fc-widget__empty">Not found</div>
	{:else if entries.length === 0}
		<pre class="fc-widget__raw">{compact(part.output)}</pre>
	{:else}
		<dl class="fc-widget__list">
			{#each entries as [key, value] (key)}
				<div class="fc-widget__row">
					<dt>{key}</dt>
					<dd>{compact(value)}</dd>
				</div>
			{/each}
		</dl>
	{/if}
</div>

<style>
	.fc-widget { width: 100%; min-width: 0; font-size: 12px; line-height: 1.4; color: var(--fc-chat-assistant-bubble-fg, #1f2328); }
	.fc-widget__head { margin-bottom: 6px; }
	.fc-widget__title { font-weight: 600; }
	.fc-widget__empty { padding: 8px 10px; border: 1px solid var(--fc-chat-border, #ddd); border-radius: 10px; color: var(--fc-chat-muted, #59636e); background: var(--fc-chat-assistant-bubble-bg, #f6f8fa); }
	.fc-widget__list { display: grid; gap: 4px; margin: 0; padding: 8px 10px; border: 1px solid var(--fc-chat-border, #ddd); border-radius: 10px; background: var(--fc-chat-assistant-bubble-bg, #f6f8fa); }
	.fc-widget__row { display: grid; grid-template-columns: minmax(80px, 32%) minmax(0, 1fr); gap: 8px; }
	.fc-widget__row dt { color: var(--fc-chat-muted, #59636e); font-size: 11px; overflow-wrap: anywhere; }
	.fc-widget__row dd { margin: 0; overflow-wrap: anywhere; }
	.fc-widget__raw { margin: 0; padding: 8px; overflow-x: auto; border: 1px solid var(--fc-chat-border, #ddd); border-radius: 10px; font-family: var(--fc-chat-mono-font, ui-monospace, monospace); font-size: 11px; }
</style>
