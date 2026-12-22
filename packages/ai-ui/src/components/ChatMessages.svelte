<script lang="ts">
	import type { UIMessage } from 'ai';
	import type { ChatApprovalSnippet, ChatLabels, ChatToolSnippet } from '../types';
	import ChatMessage from './ChatMessage.svelte';

	let {
		messages = [],
		label,
		labels,
		tool,
		approval,
		onApprove,
		markdown = true,
	}: {
		messages?: UIMessage[];
		label?: string;
		labels?: Partial<ChatLabels>;
		tool?: ChatToolSnippet;
		approval?: ChatApprovalSnippet;
		onApprove?: (approvalId: string, approved: boolean) => void;
		markdown?: boolean;
	} = $props();

	let container: HTMLDivElement | undefined = $state();

	// Firma ligera: evita JSON.stringify(messages) en cada token del stream.
	const scrollSignature = $derived.by(() => {
		const last = messages[messages.length - 1];
		if (!last) return '0';
		const parts = last.parts ?? [];
		let textLength = 0;
		let states = '';
		for (const part of parts) {
			const candidate = part as { text?: unknown; state?: unknown };
			if (typeof candidate.text === 'string') textLength += candidate.text.length;
			if (typeof candidate.state === 'string') states += candidate.state.slice(0, 1);
		}
		return `${messages.length}:${last.id}:${parts.length}:${textLength}:${states}`;
	});

	$effect(() => {
		scrollSignature;
		if (container) container.scrollTop = container.scrollHeight;
	});
</script>

<div
	class="fc-chat-messages"
	role="log"
	aria-live="polite"
	aria-label={label}
	bind:this={container}
>
	{#each messages as message (message.id)}
		<ChatMessage {message} {labels} {tool} {approval} {onApprove} {markdown} />
	{/each}
</div>

<style>
	.fc-chat-messages {
		display: flex;
		flex: 1 1 auto;
		flex-direction: column;
		gap: 1rem;
		min-height: 0;
		padding: 16px;
		overflow-y: auto;
		scrollbar-width: thin;
	}

	/* Con pocos mensajes, la conversación se apoya en la parte inferior. */
	.fc-chat-messages > :global(.fc-chat-message:first-child) {
		margin-top: auto;
	}
</style>
