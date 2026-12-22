<script lang="ts">
	import { tick } from 'svelte';
	import {
		detectMentionTrigger,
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
		mentionItems = undefined,
		mentionsLabel = 'Fields',
		noMentionsLabel = 'No matching fields',
		onsend = undefined,
		onstop = undefined,
	}: {
		placeholder?: string;
		sendLabel?: string;
		disabled?: boolean;
		busy?: boolean;
		stopLabel?: string;
		/** Origen de menciones `@`; sin él el composer no muestra picker. */
		mentionItems?: ChatMentionSource;
		mentionsLabel?: string;
		noMentionsLabel?: string;
		/** Texto plano con las menciones serializadas como `@Label` y sus referencias. */
		onsend?: (text: string, references?: ChatReference[]) => void;
		onstop?: () => void;
	} = $props();

	let editor: HTMLDivElement | undefined = $state();
	let mentionListEl: HTMLDivElement | undefined = $state();
	let hasText = $state(false);
	let mentionOpen = $state(false);
	let mentionQuery = $state('');
	let mentionList = $state<ChatMentionItem[]>([]);
	let mentionIndex = $state(0);

	const inputDisabled = $derived(disabled || busy);
	const MENTION_SELECTOR = '.fc-chat-mention';

	function normalizeText(text: string): string {
		return text.replace(/\u00a0/g, ' ').replace(/\r\n/g, '\n');
	}

	function readRawText(): string {
		return normalizeText(editor?.innerText ?? editor?.textContent ?? '');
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

	function getEditorSelection(): Selection | null {
		if (typeof window === 'undefined' || !editor) return null;
		const selection = window.getSelection();
		if (!selection || selection.rangeCount === 0) return null;
		const range = selection.getRangeAt(0);
		if (!editor.contains(range.startContainer)) return null;
		return selection;
	}

	/** Texto del editor desde el inicio hasta el cursor (para detectar `@` en cualquier posición). */
	function textBeforeCaret(): string | null {
		if (!editor) return null;
		const selection = getEditorSelection();
		if (!selection) return null;
		const range = selection.getRangeAt(0);
		const before = document.createRange();
		before.selectNodeContents(editor);
		before.setEnd(range.startContainer, range.startOffset);
		return normalizeText(before.toString());
	}

	/** Crea un Range entre dos offsets de texto dentro del editor (incluye menciones). */
	function rangeFromTextOffsets(carrier: HTMLElement, start: number, end: number): Range | null {
		const walker = document.createTreeWalker(carrier, NodeFilter.SHOW_TEXT);
		let position = 0;
		let startNode: Text | null = null;
		let startOffset = 0;
		let endNode: Text | null = null;
		let endOffset = 0;
		let node: Node | null;
		while ((node = walker.nextNode())) {
			const textNode = node as Text;
			const length = textNode.data.length;
			if (!startNode && start >= position && start <= position + length) {
				startNode = textNode;
				startOffset = start - position;
			}
			if (!endNode && end >= position && end <= position + length) {
				endNode = textNode;
				endOffset = end - position;
			}
			if (startNode && endNode) break;
			position += length;
		}
		if (!startNode || !endNode) return null;
		const range = document.createRange();
		range.setStart(startNode, startOffset);
		range.setEnd(endNode, endOffset);
		return range;
	}

	function refreshMentions() {
		if (!mentionItems || inputDisabled) {
			closeMentions();
			return;
		}
		const before = textBeforeCaret();
		if (before === null) {
			closeMentions();
			return;
		}
		const trigger = detectMentionTrigger(before);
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

	function createMentionElement(item: ChatMentionItem): HTMLElement {
		const mention = document.createElement('span');
		mention.className = 'fc-chat-mention';
		mention.contentEditable = 'false';
		mention.dataset.mentionId = item.id;
		mention.dataset.mentionLabel = item.label;
		mention.textContent = `@${item.label}`;
		return mention;
	}

	function selectMention(item: ChatMentionItem) {
		if (!editor) return;
		const selection = getEditorSelection();
		if (!selection) {
			closeMentions();
			return;
		}
		const before = textBeforeCaret() ?? '';
		const trigger = detectMentionTrigger(before);
		const range = trigger
			? rangeFromTextOffsets(editor, trigger.start, trigger.end)
			: selection.getRangeAt(0).cloneRange();
		if (!range) {
			closeMentions();
			return;
		}
		range.deleteContents();
		range.collapse(true);
		const mention = createMentionElement(item);
		range.insertNode(mention);
		const caret = document.createRange();
		caret.setStartAfter(mention);
		caret.collapse(true);
		selection.removeAllRanges();
		selection.addRange(caret);
		editor.focus();
		closeMentions();
		syncHasText();
	}

	function collectMentionReferences(): ChatReference[] {
		if (!editor) return [];
		const refs: ChatReference[] = [];
		const seen = new Set<string>();
		for (const node of Array.from(editor.querySelectorAll<HTMLElement>(MENTION_SELECTOR))) {
			const id = node.dataset.mentionId ?? '';
			if (!id || seen.has(id)) continue;
			seen.add(id);
			const label =
				node.dataset.mentionLabel ?? (node.textContent ?? '').replace(/^@/, '');
			refs.push({ id, label });
		}
		return refs;
	}

	function mentionSibling(node: Node, direction: -1 | 1): HTMLElement | null {
		let current: Node | null = node;
		while (current && current !== editor) {
			let sibling = direction === -1 ? current.previousSibling : current.nextSibling;
			while (
				sibling &&
				sibling.nodeType === Node.TEXT_NODE &&
				(sibling.textContent ?? '') === ''
			) {
				sibling = direction === -1 ? sibling.previousSibling : sibling.nextSibling;
			}
			if (sibling) {
				return sibling instanceof HTMLElement && sibling.classList.contains('fc-chat-mention')
					? sibling
					: null;
			}
			if (current.parentNode === editor) return null;
			current = current.parentNode;
		}
		return null;
	}

	function adjacentMention(direction: -1 | 1): HTMLElement | null {
		if (!editor) return null;
		const selection = getEditorSelection();
		if (!selection) return null;
		const range = selection.getRangeAt(0);
		if (!range.collapsed) return null;
		const container = range.startContainer;
		const offset = range.startOffset;
		if (container.nodeType === Node.TEXT_NODE) {
			const textNode = container as Text;
			if (direction === -1 && offset === 0) return mentionSibling(textNode, -1);
			if (direction === 1 && offset === textNode.data.length) return mentionSibling(textNode, 1);
			return null;
		}
		if (container === editor) {
			const sibling = editor.childNodes[direction === -1 ? offset - 1 : offset];
			return sibling instanceof HTMLElement && sibling.classList.contains('fc-chat-mention')
				? sibling
				: null;
		}
		if (container instanceof HTMLElement) {
			if (direction === -1 && offset === 0) return mentionSibling(container, -1);
			if (direction === 1 && offset >= container.childNodes.length) {
				return mentionSibling(container, 1);
			}
		}
		return null;
	}

	function removeMention(node: HTMLElement) {
		const selection = window.getSelection();
		const range = document.createRange();
		range.selectNode(node);
		range.deleteContents();
		range.collapse(true);
		if (selection) {
			selection.removeAllRanges();
			selection.addRange(range);
		}
		editor?.focus();
		syncHasText();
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
		if (
			(event.key === 'Backspace' || event.key === 'Delete') &&
			!mentionOpen &&
			event.shiftKey === false
		) {
			const mention = adjacentMention(event.key === 'Backspace' ? -1 : 1);
			if (mention) {
				event.preventDefault();
				removeMention(mention);
				return;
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
		refreshMentions();
	}

	function submit() {
		if (inputDisabled || !editor) return;
		const text = readText();
		const references = collectMentionReferences();
		if (!text) return;
		onsend?.(text, references);
		editor.textContent = '';
		hasText = false;
		closeMentions();
		editor.focus();
	}

	function handleMentionMousedown(event: MouseEvent) {
		const target = event.target as HTMLElement | null;
		const mention = target?.closest?.('.fc-chat-mention') as HTMLElement | null;
		if (!mention) return;
		event.preventDefault();
		removeMention(mention);
	}

	function handleFocusOut(event: FocusEvent) {
		if (!mentionOpen) return;
		const root = event.currentTarget as HTMLElement | null;
		const next = event.relatedTarget as Node | null;
		if (!root || !next || !root.contains(next)) closeMentions();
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
			onmousedown={handleMentionMousedown}
			onclick={() => refreshMentions()}
		></div>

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

	.fc-chat-composer__input {
		flex: 1 1 auto;
		box-sizing: border-box;
		min-width: 0;
		min-height: 44px;
		max-height: 160px;
		padding: 12px 14px;
		overflow-y: auto;
		border-radius: var(--fc-chat-composer-radius, 12px);
		background: var(--fc-chat-input-bg, #f6f8fa);
		color: var(--fc-chat-input-fg, #1f2328);
		font-family: var(--fc-chat-font, inherit);
		font-size: var(--fc-chat-font-size, 13px);
		line-height: 1.45;
		outline: none;
		overflow-wrap: anywhere;
		scrollbar-width: thin;
		white-space: pre-wrap;
	}

	.fc-chat-composer__input:focus-visible {
		box-shadow: 0 0 0 1px var(--fc-chat-accent, #2c67c5);
	}

	.fc-chat-composer__input :global(.fc-chat-mention) {
		display: inline-block;
		padding: 0 6px;
		margin: 0 1px;
		border-radius: 999px;
		background: var(--fc-chat-code-bg, rgba(127, 127, 127, 0.14));
		color: var(--fc-chat-fg, #1f2328);
		font-weight: 500;
		white-space: nowrap;
		cursor: pointer;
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
