<script lang="ts">
	import type { ChatLabels, ChatReasoningPart } from '../types';

	let {
		part,
		labels,
	}: {
		part: ChatReasoningPart;
		labels: ChatLabels;
	} = $props();

	let open = $state(false);
	let contentEl: HTMLDivElement | undefined = $state();
	const panelId = $props.id();
	const streaming = $derived(part.state === 'streaming' || part.state === 'started');
	const text = $derived(typeof part.text === 'string' ? part.text : '');
	const show = $derived(streaming || text.length > 0);

	$effect(() => {
		if (!open || !contentEl) return;
		// Mantiene visible el final del razonamiento mientras se streamea.
		text;
		contentEl.scrollTop = contentEl.scrollHeight;
	});
</script>

{#if show}
	<div class="fc-chat-reasoning" data-state={streaming ? 'streaming' : 'done'}>
		<button
			type="button"
			class="fc-chat-reasoning__toggle"
			aria-expanded={open}
			aria-controls={panelId}
			onclick={() => (open = !open)}
		>
			<span class="fc-chat-reasoning__chevron" data-open={open} aria-hidden="true">
				<svg width="10" height="10" viewBox="0 0 10 10" fill="none">
					<path
						d="M3.5 1.75L6.75 5L3.5 8.25"
						stroke="currentColor"
						stroke-width="1.4"
						stroke-linecap="round"
						stroke-linejoin="round"
					/>
				</svg>
			</span>
			{#if streaming}
				<span class="fc-chat-reasoning__dots" aria-hidden="true">
					<span></span><span></span><span></span>
				</span>
			{/if}
			<span class="fc-chat-reasoning__label">
				{streaming ? labels.loading : labels.reasoning}
			</span>
		</button>
		{#if open}
			<div
				bind:this={contentEl}
				id={panelId}
				class="fc-chat-reasoning__content"
				role="region"
				aria-label={labels.reasoning}
				aria-live="off"
			>
				{#if text}
					<div class="fc-chat-reasoning__text">{text}</div>
				{:else}
					<div class="fc-chat-reasoning__text fc-chat-reasoning__text--empty">
						{labels.loading}
					</div>
				{/if}
			</div>
		{/if}
	</div>
{/if}

<style>
	.fc-chat-reasoning {
		align-self: flex-start;
		max-width: 100%;
		border: 1px solid var(--fc-chat-reasoning-border, var(--fc-chat-border, #ddd));
		border-radius: 10px;
		background: var(--fc-chat-reasoning-bg, transparent);
		color: var(--fc-chat-reasoning-fg, var(--fc-chat-muted, #59636e));
		font-size: 12px;
		line-height: 1.4;
	}

	.fc-chat-reasoning__toggle {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		padding: 6px 10px;
		border: none;
		border-radius: 10px;
		background: transparent;
		color: inherit;
		font: inherit;
		cursor: pointer;
	}

	.fc-chat-reasoning__toggle:focus-visible {
		outline: 2px solid var(--fc-chat-accent, #2c67c5);
		outline-offset: 2px;
	}

	.fc-chat-reasoning__chevron {
		display: inline-flex;
		transition: transform 120ms ease;
	}

	.fc-chat-reasoning__chevron[data-open='true'] {
		transform: rotate(90deg);
	}

	.fc-chat-reasoning__label {
		color: var(--fc-chat-reasoning-fg, var(--fc-chat-muted, #59636e));
	}

	.fc-chat-reasoning__dots {
		display: inline-flex;
		align-items: center;
		gap: 2px;
	}

	.fc-chat-reasoning__dots span {
		width: 4px;
		height: 4px;
		border-radius: 50%;
		background: currentColor;
		animation: fc-chat-thinking 1.2s infinite ease-in-out;
	}

	.fc-chat-reasoning__dots span:nth-child(2) {
		animation-delay: 0.15s;
	}

	.fc-chat-reasoning__dots span:nth-child(3) {
		animation-delay: 0.3s;
	}

	.fc-chat-reasoning__content {
		max-height: 220px;
		margin: 0 10px 8px;
		padding: 8px 10px;
		overflow-y: auto;
		border-top: 1px solid var(--fc-chat-reasoning-border, var(--fc-chat-border, #ddd));
		color: var(--fc-chat-reasoning-fg, var(--fc-chat-muted, #59636e));
		font-family: var(--fc-chat-font, inherit);
		font-size: 12px;
		white-space: pre-wrap;
		overflow-wrap: anywhere;
		scrollbar-width: thin;
	}

	.fc-chat-reasoning__text--empty {
		opacity: 0.75;
	}

	@keyframes fc-chat-thinking {
		0%,
		80%,
		100% {
			opacity: 0.25;
			transform: translateY(0);
		}
		40% {
			opacity: 1;
			transform: translateY(-2px);
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.fc-chat-reasoning__dots span {
			animation: none;
			opacity: 0.75;
		}
		.fc-chat-reasoning__chevron {
			transition: none;
		}
	}
</style>
