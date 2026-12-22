<script lang="ts">
	import type { UIMessage } from 'ai';
	import {
		DEFAULT_CHAT_LABELS,
		isReasoningMessagePart,
		isToolMessagePart,
		type ChatApprovalSnippet,
		type ChatLabels,
		type ChatToolSnippet,
		type FlexiChatStatus,
	} from '../types';
	import type { ChatMentionItem, ChatMentionSource, ChatReference } from '../mentions';
	import ChatComposer from './ChatComposer.svelte';
	import ChatHeader from './ChatHeader.svelte';
	import ChatMessages from './ChatMessages.svelte';

	let {
		title = 'AI assistant',
		messages = [],
		placeholder = 'Type a message…',
		sendLabel = 'Send message',
		messagesLabel = undefined,
		disabled = false,
		status = 'ready',
		error = undefined,
		suggestions = undefined,
		labels = undefined,
		onsend = undefined,
		onstop = undefined,
		onapprove = undefined,
		onsuggestion = undefined,
		references = [],
		mentionItems = undefined,
		onremoveReference = undefined,
		onmentionselect = undefined,
		tool = undefined,
		approval = undefined,
		markdown = true,
	}: {
		title?: string;
		messages?: UIMessage[];
		placeholder?: string;
		sendLabel?: string;
		messagesLabel?: string;
		disabled?: boolean;
		status?: FlexiChatStatus;
		error?: string | Error;
		suggestions?: string[];
		labels?: Partial<ChatLabels>;
		onsend?: (text: string) => void;
		onstop?: () => void;
		onapprove?: (approvalId: string, approved: boolean) => void;
		onsuggestion?: (text: string) => void;
		references?: ChatReference[];
		mentionItems?: ChatMentionSource;
		onremoveReference?: (id: string) => void;
		onmentionselect?: (item: ChatMentionItem) => void;
		tool?: ChatToolSnippet;
		approval?: ChatApprovalSnippet;
		/** Renderiza Markdown en mensajes del asistente (default true). */
		markdown?: boolean;
	} = $props();

	const resolvedLabels = $derived({ ...DEFAULT_CHAT_LABELS, ...(labels ?? {}) });
	const busy = $derived(status === 'submitted' || status === 'streaming');
	let errorOpen = $state(false);
	const componentId = $props.id();
	const errorDetailsId = `${componentId}-error`;
	const errorInfo = $derived.by(() => {
		const raw = error instanceof Error ? error.message : typeof error === 'string' ? error : undefined;
		if (!raw) return undefined;
		let text = raw;
		if (text.trim().startsWith('{')) {
			try {
				const parsed = JSON.parse(text) as { errors?: Array<{ message?: unknown }> };
				const message = parsed?.errors?.[0]?.message;
				if (typeof message === 'string' && message.trim() !== '') text = message;
			} catch {
				// no es un JSON de error del endpoint
			}
		}
		const separator = text.indexOf('\n\n');
		if (separator === -1) return { summary: text, detail: undefined };
		const summary = text.slice(0, separator).trim();
		const detail = text.slice(separator + 2).trim();
		return detail ? { summary, detail } : { summary, detail: undefined };
	});
	// Punto pulsante estilo ChatGPT mientras esperamos el primer token o el
	// siguiente paso; en cuanto hay texto, reasoning o tool en curso desaparece.
	const showPending = $derived.by(() => {
		if (!busy) return false;
		const last = messages[messages.length - 1];
		if (!last || last.role !== 'assistant') return true;
		const parts = last.parts ?? [];
		return !parts.some(
			(part) =>
				(part.type === 'text' && (part as { state?: string }).state === 'streaming') ||
				(isReasoningMessagePart(part) && part.state === 'streaming') ||
				(isToolMessagePart(part) &&
					(part.state === 'input-streaming' || part.state === 'input-available')),
		);
	});

	function send(text: string) {
		if (disabled || busy) return;
		errorOpen = false;
		onsend?.(text);
	}

	function pickSuggestion(text: string) {
		if (onsuggestion) onsuggestion(text);
		else send(text);
	}
</script>

<section class="fc-chat" aria-label={title}>
	<ChatHeader {title} />
	<ChatMessages
		{messages}
		label={messagesLabel}
		labels={{ ...resolvedLabels, ...(labels ?? {}) }}
		{tool}
		{approval}
		{markdown}
		onApprove={onapprove}
	/>
	{#if showPending}
		<div class="fc-chat__pending" role="status" aria-live="polite" aria-label={resolvedLabels.loading}>
			<span class="fc-chat__pulse" aria-hidden="true"></span>
			<span class="fc-chat__sr-only">{resolvedLabels.loading}</span>
		</div>
	{/if}
	{#if messages.length === 0 && suggestions && suggestions.length > 0}
		<div class="fc-chat__suggestions">
			{#each suggestions as suggestion (suggestion)}
				<button type="button" onclick={() => pickSuggestion(suggestion)}>
					{suggestion}
				</button>
			{/each}
		</div>
	{/if}
	{#if errorInfo}
		<div class="fc-chat__error" role="alert">
			<div class="fc-chat__error-summary">{errorInfo.summary}</div>
			{#if errorInfo.detail}
				<button
					type="button"
					class="fc-chat__error-toggle"
					aria-expanded={errorOpen}
					aria-controls={errorDetailsId}
					onclick={() => (errorOpen = !errorOpen)}
				>
					{errorOpen ? resolvedLabels.hideErrorDetails : resolvedLabels.showErrorDetails}
				</button>
				{#if errorOpen}
					<pre id={errorDetailsId} class="fc-chat__error-details">{errorInfo.detail}</pre>
				{/if}
			{/if}
		</div>
	{/if}
	<ChatComposer
		{placeholder}
		{sendLabel}
		disabled={disabled || busy}
		{busy}
		stopLabel={resolvedLabels.stop}
		{references}
		{mentionItems}
		removeReferenceLabel={resolvedLabels.removeReference}
		mentionsLabel={resolvedLabels.mentions}
		noMentionsLabel={resolvedLabels.noMentions}
		{onsend}
		onstop={busy ? onstop : undefined}
		{onremoveReference}
		{onmentionselect}
	/>
</section>

<style>
	.fc-chat {
		display: flex;
		flex-direction: column;
		box-sizing: border-box;
		width: 100%;
		height: 100%;
		min-height: 0;
		background: var(--fc-chat-bg, transparent);
		color: var(--fc-chat-fg, #1f2328);
		font-family: var(--fc-chat-font, inherit);
		font-size: var(--fc-chat-font-size, 13px);
		line-height: 1.5;
	}

	.fc-chat__pending {
		display: flex;
		align-items: center;
		flex: 0 0 auto;
		padding: 0 16px 12px;
	}

	.fc-chat__pulse {
		width: 8px;
		height: 8px;
		border-radius: 50%;
		background: var(--fc-chat-loading-dot, var(--fc-chat-accent, #2c67c5));
		animation: fc-chat-pulse 1.2s ease-in-out infinite;
	}

	.fc-chat__sr-only {
		position: absolute;
		width: 1px;
		height: 1px;
		padding: 0;
		margin: -1px;
		overflow: hidden;
		clip: rect(0, 0, 0, 0);
		white-space: nowrap;
		border: 0;
	}

	@keyframes fc-chat-pulse {
		0%,
		100% {
			opacity: 0.4;
			transform: scale(0.82);
		}
		50% {
			opacity: 1;
			transform: scale(1.12);
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.fc-chat__pulse {
			animation: none;
			opacity: 0.8;
		}
	}

	.fc-chat__suggestions {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
		padding: 0 16px 12px;
	}

	.fc-chat__suggestions button {
		padding: 6px 10px;
		border: 1px solid var(--fc-chat-border, #ddd);
		border-radius: 999px;
		background: transparent;
		color: var(--fc-chat-fg, #1f2328);
		font: inherit;
		font-size: 12px;
		cursor: pointer;
	}

	.fc-chat__suggestions button:hover,
	.fc-chat__suggestions button:focus-visible {
		background: var(--fc-chat-input-bg, #f6f8fa);
		outline: none;
	}

	.fc-chat__error {
		margin: 0 16px 10px;
		padding: 8px 12px;
		border: 1px solid var(--fc-chat-error, #d1242f);
		border-radius: 8px;
		color: var(--fc-chat-error, #d1242f);
		font-size: 12px;
	}

	.fc-chat__error-toggle {
		margin-top: 6px;
		padding: 0;
		border: none;
		background: transparent;
		color: inherit;
		font: inherit;
		font-size: 11px;
		text-decoration: underline;
		cursor: pointer;
	}

	.fc-chat__error-toggle:focus-visible {
		outline: 2px solid var(--fc-chat-error, #d1242f);
		outline-offset: 2px;
	}

	.fc-chat__error-details {
		max-height: 180px;
		margin: 6px 0 0;
		padding: 6px 8px;
		overflow: auto;
		border-radius: 6px;
		background: var(--fc-chat-code-bg, rgba(127, 127, 127, 0.14));
		color: var(--fc-chat-fg, #1f2328);
		font-family: var(--fc-chat-mono-font, ui-monospace, SFMono-Regular, Menlo, monospace);
		font-size: 11px;
		line-height: 1.4;
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}
</style>
