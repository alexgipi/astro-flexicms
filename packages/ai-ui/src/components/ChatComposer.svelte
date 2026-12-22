<script lang="ts">
	import { tick } from 'svelte';
	import {
		detectMentionTrigger,
		stripMentionTrigger,
		type ChatMentionItem,
		type ChatMentionSource,
		type ChatReference,
	} from '../mentions';

	let {
		placeholder = 'Type a message…',
		sendLabel = 'Send message',
		disabled = false,
		busy = false,
		stopLabel = 'Stop',
		references = [],
		mentionItems = undefined,
		removeReferenceLabel = 'Remove reference',
		mentionsLabel = 'Fields',
		noMentionsLabel = 'No matching fields',
		onsend = undefined,
		onstop = undefined,
		onremoveReference = undefined,
		onmentionselect = undefined,
	}: {
		placeholder?: string;
		sendLabel?: string;
		disabled?: boolean;
		busy?: boolean;
		stopLabel?: string;
		/** Chips de campos referenciados adjuntos al mensaje (R13.3). */
		references?: ChatReference[];
		/** Origen de menciones `@`; sin él el composer no muestra picker. */
		mentionItems?: ChatMentionSource;
		removeReferenceLabel?: string;
		mentionsLabel?: string;
		noMentionsLabel?: string;
		onsend?: (text: string) => void;
		onstop?: () => void;
		onremoveReference?: (id: string) => void;
		onmentionselect?: (item: ChatMentionItem) => void;
	} = $props();

	let editor: HTMLDivElement | undefined = $state();
	let mentionListEl: HTMLDivElement | undefined = $state();
	let hasText = $state(false);
	let mentionOpen = $state(false);
	let mentionQuery = $state('');
	let mentionList = $state<ChatMentionItem[]>([]);
	let mentionIndex = $state(0);

	const inputDisabled = $derived(disabled || busy);

	function readRawText(): string {
		return (editor?.innerText ?? editor?.textContent ?? '')
			.replace(/\u00a0/g, ' ')
			.replace(/\r\n/g, '\n');
	}

	function readText(): string {
		return readRawText().trim();
	}

	function syncHasText() {
		hasText = readText().length > 0;
	}

	function closeMentions() {
		mentionOpen = false;
		mentionQuery = '';
		mentionList = [];
		mentionIndex = 0;
	}

	function refreshMentions() {
		if (!mentionItems || inputDisabled) {
			closeMentions();
			return;
		}
		const trigger = detectMentionTrigger(readRawText());
		if (!trigger) {
			closeMentions();
			return;
		}
		const queryChanged = !mentionOpen || trigger.query !== mentionQuery;
		const items = mentionItems(trigger.query) ?? [];
		mentionOpen = true;
		mentionQuery = trigger.query;
		mentionList = items.slice(0, 20);
		if (queryChanged) {
			mentionIndex = 0;
		} else if (mentionIndex >= mentionList.length) {
			mentionIndex = Math.max(0, mentionList.length - 1);
		}
	}

	function handleInput() {
		syncHasText();
		refreshMentions();
	}

	async function scrollActiveMentionIntoView() {
		await tick();
		const active = mentionListEl?.querySelector<HTMLElement>('[aria-selected="true"]');
		active?.scrollIntoView?.({ block: 'nearest' });
	}

	function handleBoxMousedown(event: MouseEvent) {
		if (event.target !== event.currentTarget) return;
		event.preventDefault();
		editor?.focus();
	}

	function selectMention(item: ChatMentionItem) {
		if (!editor) return;
		onmentionselect?.(item);
		const next = stripMentionTrigger(readRawText());
		editor.textContent = next;
		closeMentions();
		syncHasText();
		editor.focus();
		const selection = window.getSelection();
		if (selection) {
			const range = document.createRange();
			range.selectNodeContents(editor);
			range.collapse(false);
			selection.removeAllRanges();
			selection.addRange(range);
		}
	}

	function handleFocusOut(event: FocusEvent) {
		if (!mentionOpen) return;
		const root = event.currentTarget as HTMLElement | null;
		const next = event.relatedTarget as Node | null;
		if (!root || !next || !root.contains(next)) closeMentions();
	}

	function submit() {
		if (inputDisabled || !editor) return;
		const text = readText();
		if (!text) return;
		onsend?.(text);
		editor.textContent = '';
		hasText = false;
		closeMentions();
		editor.focus();
	}

	function handleKeydown(event: KeyboardEvent) {
		if (event.isComposing) return;
		if (mentionOpen) {
			if (event.key === 'ArrowDown') {
				if (mentionList.length > 0) {
					event.preventDefault();
					mentionIndex = (mentionIndex + 1) % mentionList.length;
					void scrollActiveMentionIntoView();
				}
				return;
			}
			if (event.key === 'ArrowUp') {
				if (mentionList.length > 0) {
					event.preventDefault();
					mentionIndex = (mentionIndex - 1 + mentionList.length) % mentionList.length;
					void scrollActiveMentionIntoView();
				}
				return;
			}
			if (event.key === 'Escape') {
				event.preventDefault();
				closeMentions();
				return;
			}
			if (event.key === 'Enter' && !event.shiftKey) {
				if (mentionList.length > 0) {
					event.preventDefault();
					const item = mentionList[mentionIndex];
					if (item) selectMention(item);
					return;
				}
				closeMentions();
			}
		}
		if (event.key !== 'Enter' || event.shiftKey) return;
		event.preventDefault();
		submit();
	}

	function insertPlainText(text: string) {
		if (!editor) return;
		const selection = window.getSelection();
		if (!selection || selection.rangeCount === 0) {
			editor.textContent = `${editor.textContent ?? ''}${text}`;
			return;
		}
		const range = selection.getRangeAt(0);
		if (!editor.contains(range.commonAncestorContainer)) return;
		range.deleteContents();
		const node = document.createTextNode(text);
		range.insertNode(node);
		range.setStartAfter(node);
		range.collapse(true);
		selection.removeAllRanges();
		selection.addRange(range);
	}

	function handlePaste(event: ClipboardEvent) {
		event.preventDefault();
		const text = event.clipboardData?.getData('text/plain') ?? '';
		if (!text) return;
		insertPlainText(text);
		syncHasText();
	}
</script>

<footer class="fc-chat-composer" onfocusout={handleFocusOut}>
	{#if mentionOpen}
		<div
			class="fc-chat-composer__mentions"
			role="listbox"
			aria-label={mentionsLabel}
			bind:this={mentionListEl}
		>
			{#if mentionList.length === 0}
				<div class="fc-chat-composer__mentions-empty">{noMentionsLabel}</div>
			{:else}
				{#each mentionList as item, index (item.id)}
					<button
						type="button"
						class="fc-chat-composer__mention"
						class:is-active={index === mentionIndex}
						role="option"
						aria-selected={index === mentionIndex}
						onmousedown={(event) => event.preventDefault()}
						onclick={() => selectMention(item)}
						onmouseenter={() => (mentionIndex = index)}
					>
						<span class="fc-chat-composer__mention-label">{item.label}</span>
						{#if item.hint}
							<span class="fc-chat-composer__mention-hint">{item.hint}</span>
						{/if}
					</button>
				{/each}
			{/if}
		</div>
	{/if}

	<div class="fc-chat-composer__row">
		<div class="fc-chat-composer__box" onmousedown={handleBoxMousedown}>
			{#each references as reference (reference.id)}
				<span class="fc-chat-reference">
					<span class="fc-chat-reference__label">{reference.label}</span>
					<button
						type="button"
						class="fc-chat-reference__remove"
						aria-label={`${removeReferenceLabel}: ${reference.label}`}
						title={removeReferenceLabel}
						onclick={(event) => {
							event.stopPropagation();
							onremoveReference?.(reference.id);
						}}
					>
						<span aria-hidden="true">×</span>
					</button>
				</span>
			{/each}
			<div
				class="fc-chat-composer__input"
				bind:this={editor}
				contenteditable={inputDisabled ? 'false' : 'true'}
				role="textbox"
				aria-multiline="true"
				aria-label={placeholder}
				aria-disabled={inputDisabled}
				data-placeholder={placeholder}
				spellcheck="true"
				oninput={handleInput}
				onkeydown={handleKeydown}
				onpaste={handlePaste}
			></div>
		</div>

		{#if busy && onstop}
			<button
				class="fc-chat-composer__send fc-chat-composer__stop"
				type="button"
				aria-label={stopLabel}
				title={stopLabel}
				onclick={onstop}
			>
				<svg
					width="16"
					height="16"
					viewBox="0 0 16 16"
					fill="none"
					xmlns="http://www.w3.org/2000/svg"
					aria-hidden="true"
				>
					<rect x="3" y="3" width="10" height="10" rx="2" fill="currentColor" />
				</svg>
			</button>
		{:else}
			<button
				class="fc-chat-composer__send"
				type="button"
				aria-label={sendLabel}
				title={sendLabel}
				disabled={inputDisabled || !hasText}
				onclick={submit}
			>
				<svg
					width="20"
					height="20"
					viewBox="0 0 20 20"
					fill="none"
					xmlns="http://www.w3.org/2000/svg"
					aria-hidden="true"
				>
					<path
						d="M9.33467 16.6663V4.93978L4.6374 9.63704L4.1667 9.16634L3.69599 8.69661L9.52998 2.86263L9.63447 2.77767C9.8925 2.60753 10.2433 2.63564 10.4704 2.86263L16.3034 8.69661L16.3884 8.80111C16.5588 9.05922 16.5306 9.40982 16.3034 9.63704C16.0762 9.86414 15.7255 9.89242 15.4675 9.722L15.363 9.63704L10.6647 4.9388V16.6663C10.6647 17.0336 10.367 17.3314 9.99971 17.3314C9.63259 17.3312 9.33467 17.0335 9.33467 16.6663ZM4.6374 9.63704C4.3777 9.89674 3.95569 9.89674 3.69599 9.63704C3.43657 9.37744 3.43668 8.95628 3.69599 8.69661L4.6374 9.63704Z"
						fill="currentColor"
					/>
				</svg>
			</button>
		{/if}
	</div>
</footer>

<style>
	.fc-chat-composer {
		display: flex;
		flex-direction: column;
		flex: 0 0 auto;
		gap: 8px;
		padding: 12px;
		border-top: 1px solid var(--fc-chat-border, #ddd);
		background: var(--fc-chat-bg, transparent);
	}

	.fc-chat-composer__row {
		display: flex;
		align-items: flex-end;
		gap: 10px;
	}

	.fc-chat-composer__mentions {
		display: flex;
		flex-direction: column;
		max-height: 180px;
		overflow-y: auto;
		border: 1px solid var(--fc-chat-border, #ddd);
		border-radius: var(--fc-chat-composer-radius, 12px);
		background: var(--fc-chat-input-bg, #f6f8fa);
	}

	.fc-chat-composer__mention {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 8px;
		width: 100%;
		padding: 6px 10px;
		border: none;
		background: transparent;
		color: var(--fc-chat-fg, #1f2328);
		font: inherit;
		font-size: 12px;
		text-align: left;
		cursor: pointer;
	}

	.fc-chat-composer__mention:hover,
	.fc-chat-composer__mention.is-active {
		background: var(--fc-chat-code-bg, rgba(127, 127, 127, 0.14));
	}

	.fc-chat-composer__mention:focus-visible {
		outline: 2px solid var(--fc-chat-accent, #2c67c5);
		outline-offset: -2px;
	}

	.fc-chat-composer__mention-hint {
		color: var(--fc-chat-muted, #59636e);
		font-family: var(--fc-chat-mono-font, ui-monospace, SFMono-Regular, Menlo, monospace);
		font-size: 11px;
	}

	.fc-chat-composer__mentions-empty {
		padding: 6px 10px;
		color: var(--fc-chat-muted, #59636e);
		font-size: 12px;
	}

	.fc-chat-composer__box {
		display: flex;
		flex: 1 1 auto;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px;
		box-sizing: border-box;
		min-width: 0;
		min-height: 44px;
		max-height: 160px;
		padding: 8px 10px;
		overflow-y: auto;
		border-radius: var(--fc-chat-composer-radius, 12px);
		background: var(--fc-chat-input-bg, #f6f8fa);
		color: var(--fc-chat-input-fg, #1f2328);
		scrollbar-width: thin;
	}

	.fc-chat-composer__box:focus-within {
		box-shadow: 0 0 0 1px var(--fc-chat-accent, #2c67c5);
	}

	.fc-chat-reference {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		max-width: 100%;
		padding: 3px 4px 3px 8px;
		border: 1px solid var(--fc-chat-border, #ddd);
		border-radius: 999px;
		background: var(--fc-chat-input-bg, #f6f8fa);
		color: var(--fc-chat-fg, #1f2328);
		font-size: 12px;
	}

	.fc-chat-reference__label {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.fc-chat-reference__remove {
		display: grid;
		place-items: center;
		width: 18px;
		height: 18px;
		padding: 0;
		border: none;
		border-radius: 50%;
		background: transparent;
		color: var(--fc-chat-muted, #59636e);
		font: inherit;
		line-height: 1;
		cursor: pointer;
	}

	.fc-chat-reference__remove:hover,
	.fc-chat-reference__remove:focus-visible {
		background: var(--fc-chat-code-bg, rgba(127, 127, 127, 0.14));
		color: var(--fc-chat-fg, #1f2328);
		outline: none;
	}

	.fc-chat-composer__input {
		flex: 1 1 96px;
		box-sizing: border-box;
		min-width: 48px;
		min-height: 26px;
		max-height: 120px;
		padding: 2px 4px;
		overflow-y: auto;
		border-radius: 4px;
		background: transparent;
		color: var(--fc-chat-input-fg, #1f2328);
		font-family: var(--fc-chat-font, inherit);
		font-size: var(--fc-chat-font-size, 13px);
		line-height: 1.45;
		outline: none;
		overflow-wrap: anywhere;
		scrollbar-width: thin;
		white-space: pre-wrap;
	}

	.fc-chat-composer__input:empty::before {
		content: attr(data-placeholder);
		color: var(--fc-chat-muted, #59636e);
		pointer-events: none;
	}

	.fc-chat-composer__input[aria-disabled='true'] {
		opacity: 0.7;
		cursor: default;
	}

	.fc-chat-composer__send {
		display: grid;
		place-items: center;
		flex: 0 0 auto;
		width: 36px;
		min-width: 36px;
		height: 36px;
		padding: 0;
		border: none;
		border-radius: 100%;
		background: var(--fc-chat-accent, #2c67c5);
		color: var(--fc-chat-accent-fg, #ffffff);
		cursor: pointer;
	}

	.fc-chat-composer__send:hover:not(:disabled) {
		filter: brightness(1.08);
	}

	.fc-chat-composer__send:focus-visible {
		outline: 2px solid var(--fc-chat-accent, #2c67c5);
		outline-offset: 2px;
	}

	.fc-chat-composer__send:disabled {
		opacity: 0.45;
		cursor: default;
	}
</style>
