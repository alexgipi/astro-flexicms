<script lang="ts">
	import { autoUpdate, computePosition, flip, offset, shift } from '@floating-ui/dom';
	import type { RowMenuIcon, RowMenuItem } from './row-menu';

	let {
		label,
		items,
		disabled = false,
	}: {
		label: string;
		items: RowMenuItem[];
		disabled?: boolean;
	} = $props();

	const panelId = $props.id();
	let open = $state(false);
	let positioned = $state(false);
	let activeIndex = $state(-1);
	let placement = $state<'bottom' | 'top'>('bottom');
	let caretLeft = $state(75);
	let triggerElement = $state<HTMLButtonElement>();
	let panelElement = $state<HTMLDivElement>();
	let wrapperElement = $state<HTMLDivElement>();

	function firstEnabledIndex(start: number, step: number): number {
		if (items.length === 0) return -1;
		for (let offsetIndex = 0; offsetIndex < items.length; offsetIndex++) {
			const index = (start + step * offsetIndex + items.length * 2) % items.length;
			if (!items[index]?.disabled) return index;
		}
		return -1;
	}

	function toggle() {
		if (disabled) return;
		open = !open;
		positioned = false;
		activeIndex = -1;
	}

	function close(restoreFocus = false) {
		open = false;
		positioned = false;
		activeIndex = -1;
		if (restoreFocus) triggerElement?.focus();
	}

	function select(item: RowMenuItem) {
		if (item.disabled) return;
		close();
		item.onSelect();
	}

	function move(step: number) {
		if (!open) {
			open = true;
			positioned = false;
			activeIndex = firstEnabledIndex(step > 0 ? 0 : items.length - 1, step);
			return;
		}
		const start = activeIndex < 0 ? (step > 0 ? 0 : items.length - 1) : activeIndex + step;
		activeIndex = firstEnabledIndex(start, step);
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
			activeIndex = firstEnabledIndex(
				event.key === 'Home' ? 0 : items.length - 1,
				event.key === 'Home' ? 1 : -1,
			);
			return;
		}
		if (event.key === 'Enter' || event.key === ' ') {
			if (!open) return;
			event.preventDefault();
			const item = items[activeIndex];
			if (item && !item.disabled) select(item);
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
				placement: 'bottom',
				strategy: 'fixed',
				middleware: [offset(10), flip({ padding: 8 }), shift({ padding: 8 })],
			}).then(({ x, y, placement: resolvedPlacement }) => {
				if (!panelElement || !triggerElement) return;
				panelElement.style.left = `${x}px`;
				panelElement.style.top = `${y}px`;
				const triggerRect = triggerElement.getBoundingClientRect();
				const panelWidth = panelElement.offsetWidth || 150;
				const center = triggerRect.left + triggerRect.width / 2 - x;
				caretLeft = Math.max(12, Math.min(panelWidth - 12, center));
				placement = resolvedPlacement.startsWith('top') ? 'top' : 'bottom';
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

{#snippet actionIcon(icon: RowMenuIcon)}
	{#if icon === 'plus'}
		<svg class="row-menu__icon" viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1" stroke-linecap="square" aria-hidden="true">
			<path d="M5.33333 9.99998H14.6667M9.99999 5.33331V14.6666" />
		</svg>
	{:else if icon === 'copy'}
		<svg class="row-menu__icon" viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1" stroke-linecap="square" aria-hidden="true">
			<path d="M4.66666 12.6667C3.93333 12.6667 3.33333 12.0667 3.33333 11.3333V4.66668C3.93333 3.93334 3.93333 3.33334 4.66666 3.33334H11.3333C12.0667 3.33334 12.6667 3.93334 12.6667 4.66668M8.66666 7.33334H15.3333C16.0697 7.33334 16.6667 7.9303 16.6667 8.66668V15.3333C16.6667 16.0697 16.0697 16.6667 15.3333 16.6667H8.66666C7.93028 16.6667 7.33333 16.0697 7.33333 15.3333V8.66668C7.33333 7.9303 7.93028 7.33334 8.66666 7.33334Z" />
		</svg>
	{:else if icon === 'paste'}
		<svg class="row-menu__icon" viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1" stroke-linecap="square" aria-hidden="true">
			<path d="M9.68531 4.62938H5.2634C4.92833 4.62938 4.60698 4.76248 4.37004 4.99942C4.13311 5.23635 4 5.5577 4 5.89278V14.7366C4 15.0717 4.13311 15.393 4.37004 15.63C4.60698 15.8669 4.92833 16 5.2634 16H14.1072C14.4423 16 14.7636 15.8669 15.0006 15.63C15.2375 15.393 15.3706 15.0717 15.3706 14.7366V10.3147M13.7124 4.39249C13.9637 4.14118 14.3046 4 14.66 4C15.0154 4 15.3562 4.14118 15.6075 4.39249C15.8588 4.6438 16 4.98464 16 5.34004C16 5.69544 15.8588 6.03629 15.6075 6.28759L9.91399 11.9817C9.76399 12.1316 9.57868 12.2413 9.37515 12.3008L7.56027 12.8314C7.50591 12.8472 7.44829 12.8482 7.39344 12.8341C7.33859 12.8201 7.28853 12.7915 7.24849 12.7515C7.20845 12.7115 7.17991 12.6614 7.16586 12.6066C7.15181 12.5517 7.15276 12.4941 7.16861 12.4397L7.69924 10.6249C7.75896 10.4215 7.86888 10.2364 8.01888 10.0866L13.7124 4.39249Z" />
		</svg>
	{:else if icon === 'remove'}
		<svg class="row-menu__icon" viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1" stroke-linecap="square" aria-hidden="true">
			<path d="M14 6L6 14M6 6L14 14" />
		</svg>
	{:else if icon === 'move-up'}
		<svg class="row-menu__icon" viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1" stroke-linecap="square" aria-hidden="true" style="transform: rotate(180deg);">
			<path d="M14 8L10 12L6 8" />
		</svg>
	{:else}
		<svg class="row-menu__icon" viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1" stroke-linecap="square" aria-hidden="true">
			<path d="M14 8L10 12L6 8" />
		</svg>
	{/if}
{/snippet}

<div class="row-menu" bind:this={wrapperElement}>
	<button
		bind:this={triggerElement}
		type="button"
		class="row-menu__trigger"
		aria-label={label}
		title={label}
		aria-haspopup="menu"
		aria-expanded={open}
		aria-controls={open ? panelId : undefined}
		{disabled}
		onclick={toggle}
		onkeydown={onKeydown}
	>
		<svg viewBox="0 0 20 20" width="20" height="20" fill="currentColor" stroke="currentColor" stroke-width="1" stroke-linecap="square" aria-hidden="true">
			<path d="M10 10.6666C10.3682 10.6666 10.6667 10.3682 10.6667 9.99998C10.6667 9.63179 10.3682 9.33331 10 9.33331C9.63182 9.33331 9.33334 9.63179 9.33334 9.99998C9.33334 10.3682 9.63182 10.6666 10 10.6666Z" />
			<path d="M14.6667 10.6666C15.0349 10.6666 15.3333 10.3682 15.3333 9.99998C15.3333 9.63179 15.0349 9.33331 14.6667 9.33331C14.2985 9.33331 14 9.63179 14 9.99998C14 10.3682 14.2985 10.6666 14.6667 10.6666Z" />
			<path d="M5.33334 10.6666C5.70153 10.6666 6.00001 10.3682 6.00001 9.99998C6.00001 9.63179 5.70153 9.33331 5.33334 9.33331C4.96515 9.33331 4.66667 9.63179 4.66667 9.99998C4.66667 10.3682 4.96515 10.6666 5.33334 10.6666Z" />
		</svg>
	</button>

	{#if open}
		<div
			bind:this={panelElement}
			class="row-menu__panel"
			class:positioned
			data-placement={placement}
			id={panelId}
			role="menu"
			aria-label={label}
			style={`--row-menu-caret-left: ${caretLeft}px;`}
		>
			<div class="row-menu__caret" aria-hidden="true"></div>
			{#each items as item, index (item.id)}
				<button
					type="button"
					role="menuitem"
					class="row-menu__item"
					class:active={index === activeIndex}
					tabindex="-1"
					disabled={item.disabled}
					onclick={() => select(item)}
					onkeydown={onKeydown}
					onmouseenter={() => (activeIndex = index)}
				>
					{@render actionIcon(item.icon)}
					<span>{item.label}</span>
				</button>
			{/each}
		</div>
	{/if}
</div>

<style>
	.row-menu {
		position: relative;
		z-index: 1;
		display: flex;
		align-items: center;
		justify-content: center;
		flex: 0 0 auto;
		width: 24px;
		height: 24px;
		pointer-events: all;
	}

	.row-menu__trigger {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 20px;
		height: 20px;
		margin: 0;
		padding: 0;
		border: 0;
		border-radius: 100px;
		background: none;
		color: var(--theme-elevation-800, #2f2f2f);
		font-family: var(--font-body, system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif);
		cursor: pointer;
	}

	.row-menu__trigger:hover,
	.row-menu__trigger[aria-expanded='true'] {
		background: var(--theme-elevation-0, #fff);
	}

	.row-menu__trigger:disabled {
		opacity: 0.5;
		cursor: not-allowed;
	}

	.row-menu__trigger svg {
		display: block;
		width: 20px;
		height: 20px;
	}

	.row-menu__panel {
		position: fixed;
		top: 0;
		left: 0;
		/* Por encima de la barra sticky del DocForm (z-index 1000) y por debajo del FormDrawer (1200). */
		z-index: 1001;
		display: flex;
		flex-direction: column;
		min-width: 150px;
		max-width: min(18rem, calc(100vw - 1rem));
		padding: calc(var(--base, 20px) * 0.5);
		border-radius: 4px;
		background: var(--theme-input-bg, #fff);
		color: var(--theme-elevation-800, #2f2f2f);
		box-shadow: rgba(0, 0, 0, 0.2) 0 -2px 16px -2px;
		font-family: var(--font-body, system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif);
		font-size: 1rem;
		font-weight: 400;
		line-height: 20px;
		visibility: hidden;
	}

	.row-menu__panel.positioned {
		visibility: visible;
	}

	.row-menu__caret {
		position: absolute;
		left: var(--row-menu-caret-left, 75px);
		width: 0;
		height: 0;
		border: 8px solid transparent;
		transform: translateX(-50%);
		pointer-events: none;
	}

	.row-menu__panel[data-placement='bottom'] .row-menu__caret {
		top: -16px;
		border-bottom-color: var(--theme-input-bg, #fff);
	}

	.row-menu__panel[data-placement='top'] .row-menu__caret {
		bottom: -16px;
		border-top-color: var(--theme-input-bg, #fff);
	}

	.row-menu__item {
		display: flex;
		align-items: center;
		gap: calc(var(--base, 20px) * 0.5);
		width: 100%;
		margin: 0;
		padding: 3.5px 10px;
		border: 0;
		border-radius: 3px;
		background: none;
		color: currentColor;
		font-family: inherit;
		font-size: inherit;
		font-weight: 400;
		line-height: 20px;
		text-align: start;
		cursor: pointer;
		box-shadow: none;
	}

	.row-menu__item:hover,
	.row-menu__item:focus-visible,
	.row-menu__item.active {
		background-color: var(--theme-elevation-150, #ddd);
		outline: none;
	}

	.row-menu__item:disabled {
		color: var(--theme-elevation-350, #a8a8a8);
		background-color: transparent;
		cursor: not-allowed;
	}

	.row-menu__item:disabled:hover {
		background-color: var(--theme-elevation-50, #f5f5f5);
	}

	.row-menu__icon {
		display: block;
		flex: 0 0 auto;
		width: 20px;
		height: 20px;
	}
</style>
