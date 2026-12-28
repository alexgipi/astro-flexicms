<script lang="ts">
	import type { UIMessage } from 'ai';
	import {
		DEFAULT_CHAT_LABELS,
		getToolPartName,
		isToolMessagePart,
		type ChatLabels,
		type ChatToolPart,
		type ChatToolWidgets,
	} from '../types';
	import { DEFAULT_TOOL_WIDGETS } from '../tool-widgets';
	import { summarizeApprovalInput, type ApprovalDisplayIndex } from '../approval-summary';
	import { renderMarkdown } from '../markdown';

	let {
		message,
		labels,
		markdown = true,
		toolWidgets = undefined,
		disabledToolWidgets = undefined,
		onApprove = undefined,
		displayIndex = undefined,
	}: {
		message: UIMessage;
		labels?: Partial<ChatLabels>;
		/** Renderiza Markdown en los mensajes de texto del asistente (default true). */
		markdown?: boolean;
		/** Overrides de widgets por nombre de tool (los defaults se fusionan abajo). */
		toolWidgets?: ChatToolWidgets;
		/** Widgets por defecto desactivados con `toolWidgets.<tool>: false`. */
		disabledToolWidgets?: string[];
		onApprove?: (approvalId: string, approved: boolean) => void;
		/** Índice de documentos del historial para resolver títulos/slugs en aprobaciones. */
		displayIndex?: ApprovalDisplayIndex;
	} = $props();

	const resolvedLabels = $derived({ ...DEFAULT_CHAT_LABELS, ...(labels ?? {}) });
	const resolvedToolWidgets = $derived.by(() => {
		const merged: ChatToolWidgets = { ...DEFAULT_TOOL_WIDGETS, ...(toolWidgets ?? {}) };
		for (const name of disabledToolWidgets ?? []) delete merged[name];
		return merged;
	});

	function toolStateLabel(part: ChatToolPart): string {
		switch (part.state) {
			case 'input-streaming':
			case 'input-available':
				return resolvedLabels.toolRunning;
			case 'approval-requested':
				return resolvedLabels.approvalRequested;
			case 'approval-responded':
				return part.approval?.approved === false
					? resolvedLabels.denied
					: resolvedLabels.approved;
			case 'output-available':
				return resolvedLabels.toolDone;
			case 'output-error':
				return resolvedLabels.toolError;
			case 'output-denied':
				return resolvedLabels.denied;
			default:
				return resolvedLabels.toolCall;
		}
	}
</script>

<div
	class="fc-chat-message fc-chat-message--{message.role}"
	class:fc-chat-message--assistant={message.role === 'assistant'}
>
	{#each message.parts ?? [] as part, index (`${message.id}-${part.type}-${index}`)}
		{#if part.type === 'text'}
			{@const text = typeof part.text === 'string' ? part.text : ''}
			{#if text.trim() !== ''}
				{#if markdown && message.role === 'assistant'}
					<div class="fc-chat-message__bubble fc-chat-message__bubble--markdown">
						{@html renderMarkdown(text)}
					</div>
				{:else}
					<div class="fc-chat-message__bubble">{text}</div>
				{/if}
			{/if}
		{:else if isToolMessagePart(part)}
			{@const toolPart = part as ChatToolPart}
			{@const toolName = getToolPartName(toolPart)}
			{@const Widget = resolvedToolWidgets[toolName]}
			{@const approvalSummary =
				toolPart.state === 'approval-requested'
					? summarizeApprovalInput(toolName, toolPart.input, displayIndex)
					: null}
			{#if Widget && (toolPart.state === 'output-available' || ((toolName === 'admin_richtext_propose') && (toolPart.state === 'input-available' || toolPart.state === 'input-streaming')))}
				<div class="fc-chat-tool-widget" data-tool={toolName}>
					<Widget part={toolPart} />
				</div>
			{:else}
				<div class="fc-chat-tool" data-state={toolPart.state} data-tool={toolName}>
					<span class="fc-chat-tool__name">{toolName}</span>
					<span class="fc-chat-tool__state">{toolStateLabel(toolPart)}</span>
					{#if toolPart.state === 'output-error' && toolPart.errorText}
						<span class="fc-chat-tool__error">{toolPart.errorText}</span>
					{/if}
					{#if approvalSummary}
						<div class="fc-chat-tool__approval">
							<span class="fc-chat-tool__approval-title">{approvalSummary.title}</span>
							<ul class="fc-chat-tool__approval-rows">
								{#each approvalSummary.rows as row, rowIndex (rowIndex)}
									<li>{row}</li>
								{/each}
							</ul>
						</div>
					{/if}
					{#if toolPart.state === 'approval-requested' && toolPart.approval && onApprove}
						<span class="fc-chat-tool__approval-actions">
							<button
								type="button"
								class="fc-chat-tool__approve"
								onclick={() => onApprove(toolPart.approval!.id, true)}
							>
								{resolvedLabels.approve}
							</button>
							<button
								type="button"
								class="fc-chat-tool__deny"
								onclick={() => onApprove(toolPart.approval!.id, false)}
							>
								{resolvedLabels.deny}
							</button>
						</span>
					{/if}
				</div>
			{/if}
		{/if}
	{/each}
</div>

<style>
	.fc-chat-message {
		display: flex;
		flex-direction: column;
		gap: 6px;
		align-self: flex-start;
		max-width: 85%;
	}

	.fc-chat-message--user {
		align-self: flex-end;
		align-items: flex-end;
	}

	.fc-chat-message__bubble {
		padding: 10px 14px;
		border-end-start-radius: 4px;
		border-end-end-radius: var(--fc-chat-radius, 12px);
		border-start-start-radius: var(--fc-chat-radius, 12px);
		border-start-end-radius: var(--fc-chat-radius, 12px);
		background: var(--fc-chat-assistant-bubble-bg, #f6f8fa);
		color: var(--fc-chat-assistant-bubble-fg, #1f2328);
		font-size: var(--fc-chat-font-size, 13px);
		line-height: 1.5;
		overflow-wrap: anywhere;
		white-space: pre-wrap;
	}

	.fc-chat-message--user .fc-chat-message__bubble {
		border-end-start-radius: var(--fc-chat-radius, 12px);
		border-end-end-radius: 4px;
		background: var(--fc-chat-user-bubble-bg, #2c67c5);
		color: var(--fc-chat-user-bubble-fg, #ffffff);
	}

	.fc-chat-message__bubble--markdown {
		white-space: normal;
	}

	.fc-chat-message__bubble--markdown :global(p) {
		margin: 0 0 0.6em;
	}

	.fc-chat-message__bubble--markdown :global(p:last-child) {
		margin-bottom: 0;
	}

	.fc-chat-message__bubble--markdown :global(h1),
	.fc-chat-message__bubble--markdown :global(h2),
	.fc-chat-message__bubble--markdown :global(h3),
	.fc-chat-message__bubble--markdown :global(h4),
	.fc-chat-message__bubble--markdown :global(h5),
	.fc-chat-message__bubble--markdown :global(h6) {
		margin: 0.7em 0 0.35em;
		font-size: 1em;
		font-weight: 600;
		line-height: 1.35;
	}

	.fc-chat-message__bubble--markdown :global(h1) {
		font-size: 1.2em;
	}

	.fc-chat-message__bubble--markdown :global(h2) {
		font-size: 1.1em;
	}

	.fc-chat-message__bubble--markdown :global(strong) {
		font-weight: 600;
	}

	.fc-chat-message__bubble--markdown :global(em) {
		font-style: italic;
	}

	.fc-chat-message__bubble--markdown :global(ul),
	.fc-chat-message__bubble--markdown :global(ol) {
		margin: 0.5em 0;
		padding-inline-start: 1.4em;
	}

	.fc-chat-message__bubble--markdown :global(li) {
		margin: 0.15em 0;
	}

	.fc-chat-message__bubble--markdown :global(blockquote) {
		margin: 0.6em 0;
		padding-inline-start: 10px;
		border-inline-start: 3px solid var(--fc-chat-border, #ddd);
		color: var(--fc-chat-muted, #59636e);
	}

	.fc-chat-message__bubble--markdown :global(a) {
		color: var(--fc-chat-accent, #2c67c5);
		text-decoration: underline;
	}

	.fc-chat-message__bubble--markdown :global(code) {
		padding: 0.1em 0.35em;
		border-radius: 4px;
		background: var(--fc-chat-code-bg, rgba(127, 127, 127, 0.14));
		font-family: var(--fc-chat-mono-font, ui-monospace, SFMono-Regular, Menlo, monospace);
		font-size: 0.92em;
	}

	.fc-chat-message__bubble--markdown :global(pre) {
		margin: 0.6em 0;
		padding: 8px 10px;
		overflow-x: auto;
		border-radius: 8px;
		background: var(--fc-chat-code-bg, rgba(127, 127, 127, 0.14));
	}

	.fc-chat-message__bubble--markdown :global(pre code) {
		padding: 0;
		background: transparent;
		font-size: 12px;
		line-height: 1.45;
	}

	.fc-chat-message__bubble--markdown :global(table) {
		width: 100%;
		margin: 0.6em 0;
		border-collapse: collapse;
		font-size: 12px;
	}

	.fc-chat-message__bubble--markdown :global(th),
	.fc-chat-message__bubble--markdown :global(td) {
		padding: 4px 6px;
		border: 1px solid var(--fc-chat-border, #ddd);
		text-align: start;
		vertical-align: top;
	}

	.fc-chat-message__bubble--markdown :global(hr) {
		margin: 0.8em 0;
		border: none;
		border-top: 1px solid var(--fc-chat-border, #ddd);
	}

	.fc-chat-tool-widget {
		min-width: 0;
		max-width: 100%;
	}

	.fc-chat-tool {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px;
		padding: 8px 12px;
		border: 1px solid var(--fc-chat-border, #ddd);
		border-radius: 10px;
		color: var(--fc-chat-muted, #59636e);
		font-size: 12px;
		line-height: 1.4;
	}

	.fc-chat-tool[data-state='output-error'] {
		border-color: var(--fc-chat-error, #d1242f);
	}

	.fc-chat-tool__name {
		color: var(--fc-chat-fg, #1f2328);
		font-family: var(--fc-chat-mono-font, ui-monospace, SFMono-Regular, Menlo, monospace);
		font-weight: 600;
	}

	.fc-chat-tool__state {
		color: var(--fc-chat-muted, #59636e);
	}

	.fc-chat-tool__error {
		flex-basis: 100%;
		color: var(--fc-chat-error, #d1242f);
		overflow-wrap: anywhere;
	}

	.fc-chat-tool__approval {
		flex-basis: 100%;
		min-width: 0;
		padding: 6px 8px;
		border: 1px solid var(--fc-chat-border, #ddd);
		border-radius: 8px;
		background: var(--fc-chat-assistant-bubble-bg, #f6f8fa);
		color: var(--fc-chat-fg, #1f2328);
	}
	.fc-chat-tool__approval-title {
		display: block;
		margin-bottom: 4px;
		font-weight: 600;
		font-size: 11px;
	}
	.fc-chat-tool__approval-rows {
		margin: 0;
		padding-inline-start: 1.2em;
		font-size: 11px;
		line-height: 1.45;
		overflow-wrap: anywhere;
	}
	.fc-chat-tool__approval-rows li {
		white-space: pre-wrap;
	}

	.fc-chat-tool__approval-actions {
		display: inline-flex;
		gap: 6px;
	}

	.fc-chat-tool__approve,
	.fc-chat-tool__deny {
		padding: 2px 8px;
		border: 1px solid var(--fc-chat-border, #ddd);
		border-radius: 6px;
		background: transparent;
		color: var(--fc-chat-fg, #1f2328);
		font: inherit;
		font-size: 11px;
		cursor: pointer;
	}

	.fc-chat-tool__approve {
		border-color: var(--fc-chat-accent, #2c67c5);
		color: var(--fc-chat-accent, #2c67c5);
	}
</style>
