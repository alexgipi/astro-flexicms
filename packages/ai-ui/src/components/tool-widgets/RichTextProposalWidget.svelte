<script lang="ts">
	import { getToolPartName, type ChatToolPart } from '../../types';

	let { part }: { part: ChatToolPart } = $props();

	const toolName = $derived(getToolPartName(part));

	interface ProposalInput {
		summary?: unknown;
		path?: unknown;
		operations?: unknown[];
	}

	interface OperationInput {
		op?: unknown;
		ref?: unknown;
		label?: unknown;
	}

	const input = $derived.by((): ProposalInput => {
		const raw = part.input;
		if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
		return raw as ProposalInput;
	});

	const operations = $derived(
		Array.isArray(input.operations) ? (input.operations as OperationInput[]) : [],
	);

	const summary = $derived(
		typeof input.summary === 'string' && input.summary.trim() !== ''
			? input.summary.trim()
			: toolName === 'admin_richtext_propose'
				? 'Proposed richText change'
				: '',
	);

	const output = $derived.by((): Record<string, unknown> | null => {
		const raw = part.output;
		if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
		return raw as Record<string, unknown>;
	});

	const status = $derived.by(() => {
		if (output && typeof output.status === 'string') return output.status;
		if (part.state === 'output-error') return 'error';
		if (part.state === 'output-available') return 'done';
		return 'pending';
	});

	const statusLabel = $derived.by(() => {
		switch (status) {
			case 'accepted':
				return 'Accepted';
			case 'rejected':
				return 'Discarded';
			case 'stale':
				return 'Stale';
			case 'superseded':
				return 'Superseded';
			case 'error':
				return 'Error';
			case 'done':
				return 'Done';
			default:
				return 'Waiting for review';
		}
	});

	const applied = $derived(
		output && typeof output.appliedOperations === 'number'
			? output.appliedOperations
			: undefined,
	);

	const message = $derived(
		output && typeof output.message === 'string' ? output.message : undefined,
	);

	function operationLabel(operation: OperationInput, index: number): string {
		if (typeof operation.label === 'string' && operation.label.trim() !== '') {
			return operation.label;
		}
		const kind = typeof operation.op === 'string' ? operation.op : 'operation';
		const ref = typeof operation.ref === 'string' ? ` (${operation.ref})` : '';
		return `${index + 1}. ${kind}${ref}`;
	}
</script>

<div class="fc-widget fc-widget--richtext" data-status={status}>
	<div class="fc-widget__header">
		<span class="fc-widget__title">{summary}</span>
		<span class="fc-widget__status" aria-live="polite">{statusLabel}</span>
	</div>
	{#if typeof input.path === 'string' && input.path !== ''}
		<span class="fc-widget__path">{input.path}</span>
	{/if}
	{#if operations.length > 0}
		<ol class="fc-widget__ops">
			{#each operations as operation, index}
				<li>{operationLabel(operation, index)}</li>
			{/each}
		</ol>
	{/if}
	{#if applied !== undefined}
		<span class="fc-widget__meta">{applied} applied</span>
	{/if}
	{#if message}
		<span class="fc-widget__message">{message}</span>
	{/if}
</div>

<style>
	.fc-widget {
		display: flex;
		flex-direction: column;
		gap: 6px;
		padding: 8px 10px;
		border: 1px solid var(--fc-chat-border, #ddd);
		border-radius: 10px;
		background: var(--fc-chat-assistant-bubble-bg, #f6f8fa);
		color: var(--fc-chat-assistant-bubble-fg, #1f2328);
		font-size: 12px;
		line-height: 1.45;
	}
	.fc-widget[data-status='stale'],
	.fc-widget[data-status='error'] {
		border-color: var(--fc-chat-error, #d1242f);
	}
	.fc-widget__header {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		justify-content: space-between;
		gap: 6px;
	}
	.fc-widget__title {
		font-weight: 600;
	}
	.fc-widget__status {
		color: var(--fc-chat-muted, #59636e);
		font-size: 11px;
	}
	.fc-widget__path {
		font-family: var(--fc-chat-mono-font, ui-monospace, SFMono-Regular, Menlo, monospace);
		font-size: 11px;
		color: var(--fc-chat-muted, #59636e);
	}
	.fc-widget__ops {
		margin: 0;
		padding-inline-start: 1.4em;
		font-size: 11px;
	}
	.fc-widget__ops li + li {
		margin-top: 2px;
	}
	.fc-widget__meta,
	.fc-widget__message {
		color: var(--fc-chat-muted, #59636e);
		font-size: 11px;
		overflow-wrap: anywhere;
	}
</style>
