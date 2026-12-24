<script lang="ts">
	import type { ChatToolPart } from '../../types';
	import ContentDocumentWidget from './ContentDocumentWidget.svelte';

	let { part }: { part: ChatToolPart } = $props();
</script>

<div class="fc-widget-host">
	<ContentDocumentWidget {part} title="Document" />
</div>

<style>
	.fc-widget-host {
		min-width: 0;
		color: var(--fc-chat-assistant-bubble-fg, #1f2328);
	}
</style>
