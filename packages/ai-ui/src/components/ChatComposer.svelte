<script lang="ts">
	let {
		placeholder = 'Type a message…',
		sendLabel = 'Send message',
		disabled = false,
		busy = false,
		stopLabel = 'Stop',
		onsend = undefined,
		onstop = undefined,
	}: {
		placeholder?: string;
		sendLabel?: string;
		disabled?: boolean;
		busy?: boolean;
		stopLabel?: string;
		onsend?: (text: string) => void;
		onstop?: () => void;
	} = $props();

	let editor: HTMLDivElement | undefined = $state();
	let hasText = $state(false);

	const inputDisabled = $derived(disabled || busy);

	function readText(): string {
		return (editor?.innerText ?? editor?.textContent ?? '')
			.replace(/\u00a0/g, ' ')
			.replace(/\r\n/g, '\n')
			.trim();
	}

	function syncHasText() {
		hasText = readText().length > 0;
	}

	function submit() {
		if (inputDisabled || !editor) return;
		const text = readText();
		if (!text) return;
		onsend?.(text);
		editor.textContent = '';
		hasText = false;
		editor.focus();
	}

	function handleKeydown(event: KeyboardEvent) {
		if (event.key !== 'Enter' || event.shiftKey) return;
		if (event.isComposing) return;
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

<footer class="fc-chat-composer">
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
		oninput={syncHasText}
		onkeydown={handleKeydown}
		onpaste={handlePaste}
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
</footer>

<style>
	.fc-chat-composer {
		display: flex;
		align-items: flex-end;
		flex: 0 0 auto;
		gap: 10px;
		padding: 12px;
		border-top: 1px solid var(--fc-chat-border, #ddd);
		background: var(--fc-chat-bg, transparent);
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
