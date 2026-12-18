<script lang="ts">
	import { autoUpdate, computePosition, flip, offset, shift } from '@floating-ui/dom';
	import { getTranslation } from '../../svelte-i18n.svelte';
	const { t } = getTranslation();

	interface Props {
		value: number;
		options: readonly number[];
		onchange: (value: number) => void;
		label?: string;
	}

	let { value, options, onchange, label = t('general.perPage') }: Props = $props();

	const panelId = $props.id();
	let open = $state(false);
	let positioned = $state(false);
	let triggerElement = $state<HTMLButtonElement>();
	let panelElement = $state<HTMLDivElement>();
	let wrapperElement = $state<HTMLDivElement>();
	let activeIndex = $state(-1);

	function toggle() {
		open = !open;
		positioned = false;
		activeIndex = open ? Math.max(0, options.indexOf(value)) : -1;
	}

	function close(restoreFocus = false) {
		open = false;
		positioned = false;
		activeIndex = -1;
		if (restoreFocus) triggerElement?.focus();
	}

	function select(option: number) {
		open = false;
		positioned = false;
		activeIndex = -1;
		if (option !== value) onchange(option);
		triggerElement?.focus();
	}

	function onTriggerKeydown(event: KeyboardEvent) {
		if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
			event.preventDefault();
			if (!open) {
				open = true;
				activeIndex = Math.max(0, options.indexOf(value));
				return;
			}
			const delta = event.key === 'ArrowDown' ? 1 : -1;
			activeIndex = (activeIndex + delta + options.length) % options.length;
			return;
		}
		if (event.key === 'Enter' || event.key === ' ') {
			if (!open) return;
			event.preventDefault();
			const option = options[activeIndex];
			if (option !== undefined) select(option);
			return;
		}
		if (event.key === 'Escape' && open) {
			event.preventDefault();
			close(true);
		}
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

<div class="per-page" bind:this={wrapperElement}>
	<button
		bind:this={triggerElement}
		type="button"
		class="per-page-trigger"
		aria-haspopup="listbox"
		aria-expanded={open}
		aria-controls={open ? panelId : undefined}
		onclick={toggle}
		onkeydown={onTriggerKeydown}
	>
		<span class="per-page-label">{label}:</span>
		<span class="per-page-value">{value}</span>
		<svg class="per-page-chevron" viewBox="0 0 16 16" aria-hidden="true">
			<path d="m4 6 4 4 4-4" />
		</svg>
	</button>

	{#if open}
		<div
			bind:this={panelElement}
			class="per-page-panel"
			class:positioned
			id={panelId}
			role="listbox"
			aria-label={`${label}: opciones`}
		>
			{#each options as option (option)}
				<button
					type="button"
					class="per-page-option"
					class:selected={option === value}
					class:active={option === options[activeIndex]}
					role="option"
					aria-selected={option === value}
					tabindex="-1"
					onclick={() => select(option)}
					onmouseenter={() => (activeIndex = options.indexOf(option))}
				>
					<span>{option}</span>
					{#if option === value}
						<svg class="per-page-check" viewBox="0 0 16 16" aria-hidden="true">
							<path d="m3.5 8.5 3 3 6-7" />
						</svg>
					{/if}
				</button>
			{/each}
		</div>
	{/if}
</div>

<style>
	.per-page {
		display: inline-flex;
	}

	.per-page-trigger {
		display: inline-flex;
		align-items: center;
		gap: 0.3rem;
		padding: 0.25rem 0.3rem;
		border: none;
		border-radius: var(--admin-radius-sm);
		background: transparent;
		color: var(--admin-fg-muted);
		font-size: 13px;
		line-height: 1.4;
		cursor: pointer;
	}

	.per-page-trigger:hover {
		background: var(--theme-elevation-100);
		color: var(--admin-fg);
	}

	.per-page-label {
		white-space: nowrap;
	}

	.per-page-value {
		color: var(--admin-fg);
		font-weight: 600;
	}

	.per-page-chevron {
		width: 14px;
		height: 14px;
		fill: none;
		stroke: currentColor;
		stroke-width: 1.5;
		stroke-linecap: round;
		stroke-linejoin: round;
		transition: transform 120ms ease;
	}

	.per-page-trigger[aria-expanded='true'] .per-page-chevron {
		transform: rotate(180deg);
	}

	.per-page-panel {
		position: fixed;
		top: 0;
		left: 0;
		z-index: 80;
		display: flex;
		flex-direction: column;
		min-width: 7rem;
		padding: 4px;
		border: 1px solid var(--admin-border);
		border-radius: 6px;
		background: var(--admin-bg);
		box-shadow: 0 8px 24px rgb(0 0 0 / 12%);
		visibility: hidden;
	}

	.per-page-panel.positioned {
		visibility: visible;
	}

	.per-page-option {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 1rem;
		width: 100%;
		padding: 6px 10px;
		border: none;
		border-radius: var(--admin-radius-sm);
		background: transparent;
		color: var(--admin-fg-muted);
		font: inherit;
		font-size: 13px;
		line-height: 1.4;
		text-align: left;
		cursor: pointer;
	}

	.per-page-option:hover,
	.per-page-option.active {
		background: var(--theme-elevation-100);
		color: var(--admin-fg);
	}

	.per-page-option.selected {
		color: var(--admin-fg);
		font-weight: 600;
	}

	.per-page-check {
		width: 14px;
		height: 14px;
		fill: none;
		stroke: currentColor;
		stroke-width: 1.5;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
</style>
