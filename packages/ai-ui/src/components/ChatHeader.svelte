<script lang="ts">
	let {
		title,
		onclose = undefined,
		closeLabel = undefined,
	}: {
		title: string;
		onclose?: () => void;
		closeLabel?: string;
	} = $props();
</script>

<header class="fc-chat-header">
	<span class="fc-chat-header__title">{title}</span>
	{#if onclose}
		<button
			type="button"
			class="fc-chat-header__close"
			aria-label={closeLabel ?? 'Close chat'}
			title={closeLabel ?? 'Close chat'}
			onclick={onclose}
		>
			<svg
				xmlns="http://www.w3.org/2000/svg"
				width="16"
				height="16"
				viewBox="0 0 24 24"
				fill="none"
				stroke="currentColor"
				stroke-width="2"
				stroke-linecap="round"
				stroke-linejoin="round"
				aria-hidden="true"
			>
				<path d="M18 6 6 18" />
				<path d="m6 6 12 12" />
			</svg>
		</button>
	{/if}
</header>

<style>
	.fc-chat-header {
		display: flex;
		align-items: center;
		flex: 0 0 auto;
		gap: 8px;
		box-sizing: border-box;
		height: var(--fc-chat-header-height, 57px);
		padding: 16px 20px;
		border-bottom: 1px solid var(--fc-chat-border, #ddd);
	}

	.fc-chat-header__title {
		min-width: 0;
		flex: 1 1 auto;
		overflow: hidden;
		color: var(--fc-chat-fg, #1f2328);
		font-size: 14px;
		font-weight: 600;
		line-height: 1.4;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.fc-chat-header__close {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		flex: 0 0 auto;
		width: 28px;
		height: 28px;
		padding: 0;
		border: 1px solid var(--fc-chat-border, #ddd);
		border-radius: 6px;
		background: transparent;
		color: var(--fc-chat-muted, #59636e);
		cursor: pointer;
	}

	.fc-chat-header__close:hover,
	.fc-chat-header__close:focus-visible {
		background: var(--fc-chat-assistant-bubble-bg, #f6f8fa);
		color: var(--fc-chat-fg, #1f2328);
		outline: none;
	}
</style>
