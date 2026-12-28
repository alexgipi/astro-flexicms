<script lang="ts">
	import {
		autoUpdate,
		computePosition,
		flip,
		offset,
		shift,
		size,
		type Placement,
		type ReferenceElement,
	} from '@floating-ui/dom';
	import type { Snippet } from 'svelte';

	interface Props {
		open: boolean;
		reference: ReferenceElement | null;
		/** Elemento que alterna el panel; un pointerdown en él no lo descarta. */
		trigger?: Element | null;
		placement?: Placement;
		offsetPx?: number;
		class?: string;
		role?: string;
		ariaLabel?: string;
		ariaLive?: 'off' | 'polite' | 'assertive';
		focusOnOpen?: boolean;
		onDismiss?: () => void;
		children?: Snippet;
	}

	const {
		open,
		reference,
		trigger = null,
		placement = 'bottom-start',
		offsetPx = 6,
		class: className = undefined,
		role = undefined,
		ariaLabel = undefined,
		ariaLive = undefined,
		focusOnOpen = false,
		onDismiss = undefined,
		children,
	}: Props = $props();

	let floatingEl = $state<HTMLElement | undefined>();

	$effect(() => {
		const isOpen = open;
		const ref = reference;
		const element = floatingEl;
		if (!isOpen || !ref || !element) return;
		element.style.visibility = 'hidden';
		let hasFocused = false;
		const update = () => {
			if (!floatingEl || !ref) return;
			void computePosition(ref, floatingEl, {
				placement,
				strategy: 'fixed',
				middleware: [
					offset(offsetPx),
					flip({ padding: 8 }),
					shift({ padding: 8 }),
					size({
						padding: 8,
						apply({ availableWidth, availableHeight }) {
							if (!floatingEl) return;
							floatingEl.style.maxWidth = `${Math.max(220, Math.min(availableWidth, 420))}px`;
							floatingEl.style.maxHeight = `${Math.max(140, Math.min(availableHeight, 440))}px`;
						},
					}),
				],
			}).then(({ x, y }) => {
				if (!floatingEl) return;
				floatingEl.style.left = `${x}px`;
				floatingEl.style.top = `${y}px`;
				floatingEl.style.visibility = 'visible';
				if (focusOnOpen && !hasFocused) {
					hasFocused = true;
					floatingEl
						.querySelector<HTMLElement>('input, textarea, select')
						?.focus();
				}
			});
		};
		const stopAutoUpdate = autoUpdate(ref, element, update, {
			ancestorScroll: true,
			ancestorResize: true,
			elementResize: true,
			layoutShift: true,
		});
		const onWindowScroll = () => update();
		window.addEventListener('scroll', onWindowScroll, { passive: true });
		window.addEventListener('resize', onWindowScroll, { passive: true });
		return () => {
			stopAutoUpdate();
			window.removeEventListener('scroll', onWindowScroll);
			window.removeEventListener('resize', onWindowScroll);
		};
	});

	$effect(() => {
		if (!open || typeof document === 'undefined') return;
		const isOutside = (target: EventTarget | null) => {
			if (!(target instanceof Node)) return false;
			if (floatingEl?.contains(target)) return false;
			if (reference instanceof Element && reference.contains(target)) return false;
			if (trigger?.contains(target)) return false;
			return true;
		};
		const onPointerDown = (event: PointerEvent) => {
			if (!isOutside(event.target)) return;
			onDismiss?.();
		};
		document.addEventListener('pointerdown', onPointerDown, true);
		return () => document.removeEventListener('pointerdown', onPointerDown, true);
	});
</script>

{#if open}
	<div
		bind:this={floatingEl}
		class={className}
		role={role}
		aria-label={ariaLabel}
		aria-live={ariaLive}
		style="visibility: hidden; position: fixed;"
	>
		{#if children}
			{@render children()}
		{/if}
	</div>
{/if}
