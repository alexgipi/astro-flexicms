<script lang="ts">
	import { autoUpdate, computePosition, flip, offset, shift } from '@floating-ui/dom';

	export interface MoreAction {
		label: string;
		onSelect: () => void;
		disabled?: boolean;
	}

	let {
		label,
		actions,
		compact = false,
	}: {
		label: string;
		actions: MoreAction[];
		compact?: boolean;
	} = $props();

	const panelId = $props.id();
	let open = $state(false);
	let positioned = $state(false);
	let activeIndex = $state(-1);
	let triggerElement = $state<HTMLButtonElement>();
	let panelElement = $state<HTMLDivElement>();
	let wrapperElement = $state<HTMLDivElement>();

	function toggle() {
		open = !open;
		positioned = false;
		activeIndex = open ? firstEnabledIndex(0, 1) : -1;
	}

	function close(restoreFocus = false) {
		open = false;
		positioned = false;
		activeIndex = -1;
		if (restoreFocus) triggerElement?.focus();
	}

	function firstEnabledIndex(start: number, step: number): number {
		if (actions.length === 0) return -1;
		for (let offsetIndex = 0; offsetIndex < actions.length; offsetIndex++) {
			const index = (start + step * offsetIndex + actions.length * 2) % actions.length;
			if (!actions[index]?.disabled) return index;
		}
		return -1;
	}

	function select(action: MoreAction) {
		close();
		action.onSelect();
	}

	function move(step: number) {
		if (!open) {
			open = true;
			positioned = false;
			activeIndex = firstEnabledIndex(0, 1);
			return;
		}
		activeIndex = firstEnabledIndex(activeIndex < 0 ? 0 : activeIndex + step, step);
	}

	function onKeydown(event: KeyboardEvent) {
		if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
			event.preventDefault();
			move(event.key === 'ArrowDown' ? 1 : -1);
			return;
		}
		if (event.key === 'Home' || event.key === 'End') {
			if (!open) return;
			event.preventDefault();
			activeIndex = firstEnabledIndex(event.key === 'Home' ? 0 : actions.length - 1, event.key === 'Home' ? 1 : -1);
			return;
		}
		if (event.key === 'Enter' || event.key === ' ') {
			if (!open) return;
			event.preventDefault();
			const action = actions[activeIndex];
			if (action && !action.disabled) select(action);
			return;
		}
		if (event.key === 'Escape' && open) {
			event.preventDefault();
			close(true);
			return;
		}
		if (event.key === 'Tab' && open) close();
	}

	$effect(() => {
		if (!open) return;
		const reference = triggerElement;
		const floating = panelElement;
		if (!reference || !floating) return;
		return autoUpdate(reference, floating, () => {
			void computePosition(reference, floating, {
				placement: 'bottom-end',
				strategy: 'fixed',
				middleware: [offset(6), flip({ padding: 8 }), shift({ padding: 8 })],
			}).then(({ x, y }) => {
				floating.style.left = `${x}px`;
				floating.style.top = `${y}px`;
				positioned = true;
			});
		});
	});

	$effect(() => {
		if (!open) return;
		const onPointerDown = (event: PointerEvent) => {
			if (event.target instanceof Node && !wrapperElement?.contains(event.target)) close();
		};
		const onWindowKeydown = (event: KeyboardEvent) => {
			if (event.key === 'Escape') close(true);
		};
		document.addEventListener('pointerdown', onPointerDown);
		window.addEventListener('keydown', onWindowKeydown);
		return () => {
			document.removeEventListener('pointerdown', onPointerDown);
			window.removeEventListener('keydown', onWindowKeydown);
		};
	});
</script>

{#if actions.length > 0}
	<div class="more-actions" class:compact bind:this={wrapperElement}>
		<button
			bind:this={triggerElement}
			type="button"
			class="more-actions__trigger"
			aria-label={label}
			title={label}
			aria-haspopup="menu"
			aria-expanded={open}
			aria-controls={open ? panelId : undefined}
			onclick={toggle}
			onkeydown={onKeydown}
		>
			<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="1"/><circle cx="12" cy="5" r="1"/><circle cx="12" cy="19" r="1"/></svg>
		</button>

		{#if open}
			<div
				bind:this={panelElement}
				class="more-actions__panel"
				class:positioned
				id={panelId}
				role="menu"
				aria-label={label}
			>
				{#each actions as action, index (action.label)}
					<button
						type="button"
						role="menuitem"
						class="more-actions__item"
						class:active={index === activeIndex}
						tabindex="-1"
						disabled={action.disabled}
						onclick={() => select(action)}
						onkeydown={onKeydown}
						onmouseenter={() => (activeIndex = index)}
					>{action.label}</button>
				{/each}
			</div>
		{/if}
	</div>
{/if}

<style>
	.more-actions {
		display: inline-flex;
	}

	.more-actions__trigger {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 35px;
		height: 35px;
		padding: 0;
		border: 1px solid var(--admin-border);
		border-radius: var(--admin-radius-sm);
		background: var(--admin-bg);
		color: var(--admin-fg);
		cursor: pointer;
	}

	.more-actions__trigger:hover,
	.more-actions__trigger[aria-expanded='true'] {
		border-color: var(--admin-accent);
		color: var(--admin-accent);
	}

	.more-actions.compact .more-actions__trigger {
		width: 28px;
		height: 28px;
		border-color: transparent;
		background: transparent;
		color: var(--admin-fg-muted);
	}

	.more-actions.compact .more-actions__trigger:hover,
	.more-actions.compact .more-actions__trigger[aria-expanded='true'] {
		border-color: transparent;
		background: var(--theme-elevation-150);
		color: var(--admin-fg);
	}

	.more-actions__trigger svg {
		width: 20px;
		height: 20px;
	}

	.more-actions.compact .more-actions__trigger svg {
		width: 18px;
		height: 18px;
	}

	.more-actions__panel {
		position: fixed;
		top: 0;
		left: 0;
		/* La barra sticky del DocForm tiene z-index 1000 y los drawers 1200:
		   el panel queda por encima de ambos. */
		z-index: 1300;
		display: flex;
		flex-direction: column;
		width: max-content;
		min-width: 12rem;
		max-width: min(18rem, calc(100vw - 1rem));
		padding: 4px;
		border: 1px solid var(--admin-border);
		border-radius: 6px;
		background: var(--admin-bg);
		box-shadow: 0 8px 24px rgb(0 0 0 / 12%);
		visibility: hidden;
	}

	.more-actions__panel.positioned {
		visibility: visible;
	}

	.more-actions__item {
		width: 100%;
		padding: 8px 10px;
		border: none;
		border-radius: var(--admin-radius-sm);
		background: transparent;
		color: var(--admin-fg-muted);
		font: inherit;
		font-size: 13px;
		line-height: 1.4;
		text-align: start;
		cursor: pointer;
	}

	.more-actions__item:hover,
	.more-actions__item.active {
		background: var(--theme-elevation-100);
		color: var(--admin-fg);
	}

	.more-actions__item:disabled {
		opacity: 0.5;
		cursor: not-allowed;
	}
</style>
