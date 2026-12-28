<script lang="ts">
	import { getToolPartName, type ChatToolPart } from '../../types';

	let { part, title = undefined }: { part: ChatToolPart; title?: string } = $props();

	const resolvedTitle = $derived.by(() => {
		if (title) return title;
		const toolName = getToolPartName(part);
		if (toolName === 'content_delete') return 'Deleted';
		if (toolName === 'content_restore') return 'Restored';
		if (toolName === 'content_create') return 'Content created';
		return 'Content updated';
	});

	const entries = $derived.by(() => {
		const output = part.output;
		if (!output || typeof output !== 'object' || Array.isArray(output)) return [];
		return Object.entries(output as Record<string, unknown>).slice(0, 8);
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

<div class="fc-widget fc-widget--mutation">
	<span class="fc-widget__title">{resolvedTitle}</span>
	{#if entries.length > 0}
		<span class="fc-widget__meta">
			{#each entries as [key, value], index (key)}
				{index > 0 ? ' · ' : ''}{key}: {display(value)}
			{/each}
		</span>
	{/if}
</div>

<style>
	.fc-widget { display: inline-flex; flex-wrap: wrap; align-items: baseline; gap: 6px; padding: 8px 10px; border: 1px solid var(--fc-chat-border, #ddd); border-radius: 10px; background: var(--fc-chat-assistant-bubble-bg, #f6f8fa); color: var(--fc-chat-assistant-bubble-fg, #1f2328); font-size: 12px; line-height: 1.4; }
	.fc-widget__title { font-weight: 600; }
	.fc-widget__meta { color: var(--fc-chat-muted, #59636e); font-size: 11px; overflow-wrap: anywhere; }
</style>
