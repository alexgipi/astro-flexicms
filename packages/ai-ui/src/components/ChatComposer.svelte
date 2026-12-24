<script lang="ts">
	let {
		placeholder = 'Type a message…',
		sendLabel = 'Send message',
		stopLabel = 'Stop',
		disabled = false,
		busy = false,
		onsend = undefined,
		onstop = undefined,
	}: {
		placeholder?: string;
		sendLabel?: string;
		stopLabel?: string;
		disabled?: boolean;
		busy?: boolean;
		onsend?: (text: string) => void;
		onstop?: () => void;
	} = $props();

	let text = $state('');
	let textarea: HTMLTextAreaElement | undefined = $state();

	const inputDisabled = $derived(disabled || busy);

	function submit() {
		if (inputDisabled) return;
		const value = text.trim();
		if (!value) return;
		onsend?.(value);
		text = '';
		textarea?.focus();
	}

	function handleKeydown(event: KeyboardEvent) {
		if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return;
		event.preventDefault();
		submit();
	}
</script>

<footer class="fc-chat-composer">
	<div class="fc-chat-composer__row">
		<textarea
			class="fc-chat-composer__input"
			bind:this={textarea}
			bind:value={text}
			{placeholder}
			aria-label={placeholder}
			rows="1"
			disabled={inputDisabled}
			onkeydown={handleKeydown}
		></textarea>

		{#if busy && onstop}
			<button
				class="fc-chat-composer__send fc-chat-composer__stop"
				type="button"
				aria-label={stopLabel}
				title={stopLabel}
				onclick={onstop}
			>
				<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
					<rect x="3" y="3" width="10" height="10" rx="2" fill="currentColor" />
				</svg>
			</button>
		{:else}
			<button
				class="fc-chat-composer__send"
				type="button"
				aria-label={sendLabel}
				title={sendLabel}
				disabled={inputDisabled || text.trim() === ''}
				onclick={submit}
			>
				<svg width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true">
					<path
						d="M10 16V5M5 9l5-5 5 5"
						stroke="currentColor"
						stroke-width="1.8"
						stroke-linecap="round"
						stroke-linejoin="round"
					/>
				</svg>
			</button>
		{/if}
	</div>
</footer>

<style>
	.fc-chat-composer {
		display: flex;
		flex: 0 0 auto;
		padding: 12px;
		border-top: 1px solid var(--fc-chat-border, #ddd);
	}

	.fc-chat-composer__row {
		display: flex;
		align-items: flex-end;
		gap: 8px;
		width: 100%;
	}

	.fc-chat-composer__input {
		flex: 1 1 auto;
		min-width: 0;
		min-height: 44px;
		max-height: 160px;
		box-sizing: border-box;
		padding: 12px 14px;
		resize: vertical;
		border: 1px solid var(--fc-chat-border, #ddd);
		border-radius: var(--fc-chat-composer-radius, 12px);
		background: var(--fc-chat-input-bg, #f6f8fa);
		color: var(--fc-chat-input-fg, #1f2328);
		font: inherit;
		font-size: var(--fc-chat-font-size, 13px);
		line-height: 1.45;
	}

	.fc-chat-composer__input:focus-visible {
		outline: 2px solid var(--fc-chat-accent, #2c67c5);
		outline-offset: 1px;
	}

	.fc-chat-composer__send {
		display: inline-flex;
		flex: 0 0 auto;
		align-items: center;
		justify-content: center;
		width: 40px;
		height: 40px;
		padding: 0;
		border: none;
		border-radius: 50%;
		background: var(--fc-chat-accent, #2c67c5);
		color: var(--fc-chat-accent-fg, #ffffff);
		cursor: pointer;
	}

	.fc-chat-composer__send:disabled {
		opacity: 0.5;
		cursor: default;
	}

	.fc-chat-composer__send:focus-visible {
		outline: 2px solid var(--fc-chat-accent, #2c67c5);
		outline-offset: 2px;
	}

	.fc-chat-composer__stop {
		background: var(--fc-chat-fg, #1f2328);
		color: var(--fc-chat-bg, #ffffff);
	}
</style>
