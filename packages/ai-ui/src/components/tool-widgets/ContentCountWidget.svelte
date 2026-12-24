<script lang="ts">
	import type { ChatToolPart } from '../../types';

	let { part }: { part: ChatToolPart } = $props();

	const total = $derived.by(() => {
		const output = part.output;
		if (typeof output === 'number') return output;
		if (output && typeof output === 'object' && !Array.isArray(output)) {
			const value = (output as { totalDocs?: unknown }).totalDocs;
			if (typeof value === 'number') return value;
		}
		return undefined;
	});
</script>

<div class="fc-widget fc-widget--count">
	<span class="fc-widget__label">Count</span>
	<span class="fc-widget__value">{total ?? '—'}</span>
</div>

<style>
	.fc-widget { display: inline-flex; align-items: baseline; gap: 8px; padding: 8px 10px; border: 1px solid var(--fc-chat-border, #ddd); border-radius: 10px; background: var(--fc-chat-assistant-bubble-bg, #f6f8fa); color: var(--fc-chat-assistant-bubble-fg, #1f2328); font-size: 12px; }
	.fc-widget__label { color: var(--fc-chat-muted, #59636e); }
	.fc-widget__value { font-size: 16px; font-weight: 600; }
</style>
