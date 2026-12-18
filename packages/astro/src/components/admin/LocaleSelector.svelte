<script lang="ts">
	import { autoUpdate, computePosition, flip, offset, shift } from '@floating-ui/dom';
	import { provideTranslation } from '../../svelte-i18n.svelte';
	import { provideLocale } from '../../svelte-locale.svelte';
	import { resolveConfiguredLabel } from '@flexicms/core/flexi/labels';
	import type { AdminI18nClientConfig } from '../../i18n';
	import type { AdminLocaleClientConfig } from '../../localization';

	interface Props {
		locale: AdminLocaleClientConfig;
		i18n?: AdminI18nClientConfig;
	}
	let { locale, i18n }: Props = $props();

	const translation = i18n ? provideTranslation(i18n) : undefined;
	const { t } = translation ?? provideTranslation();
	const localeContext = provideLocale(locale);

	const panelId = $props.id();
	let open = $state(false);
	let positioned = $state(false);
	let triggerElement = $state<HTMLButtonElement>();
	let panelElement = $state<HTMLDivElement>();
	let wrapperElement = $state<HTMLDivElement>();
	let activeIndex = $state(-1);

	const activeCode = $derived(localeContext.locale.activeLocale);
	const activeRtl = $derived(localeContext.locale.rtl);

	function visibleLabel(code: string, label: Parameters<typeof resolveConfiguredLabel>[0]): string {
		if (!translation) return typeof label === 'string' ? label : code;
		return resolveConfiguredLabel(label, translation.i18n.language, translation.i18n.fallbackLanguage, code);
	}

	function toggle() {
		open = !open;
		positioned = false;
		activeIndex = open ? Math.max(0, locale.locales.findIndex((l) => l.code === activeCode)) : -1;
	}

	function close(restoreFocus = false) {
		open = false;
		positioned = false;
		activeIndex = -1;
		if (restoreFocus) triggerElement?.focus();
	}

	function select(code: string) {
		open = false;
		positioned = false;
		activeIndex = -1;
		if (code !== activeCode) localeContext.locale.setLocale(code);
		triggerElement?.focus();
	}

	function onTriggerKeydown(event: KeyboardEvent) {
		if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
			event.preventDefault();
			if (!open) {
				open = true;
				activeIndex = Math.max(0, locale.locales.findIndex((l) => l.code === activeCode));
				return;
			}
			const delta = event.key === 'ArrowDown' ? 1 : -1;
			activeIndex = (activeIndex + delta + locale.locales.length) % locale.locales.length;
			return;
		}
		if (event.key === 'Enter' || event.key === ' ') {
			if (!open) return;
			event.preventDefault();
			const option = locale.locales[activeIndex];
			if (option) select(option.code);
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

<div class="locale-selector" bind:this={wrapperElement}>
	<button
		bind:this={triggerElement}
		type="button"
		class="locale-trigger"
		aria-haspopup="listbox"
		aria-expanded={open}
		aria-controls={open ? panelId : undefined}
		aria-label={t('admin.locale')}
		onclick={toggle}
		onkeydown={onTriggerKeydown}
	>
		<svg class="locale-globe" viewBox="0 0 16 16" aria-hidden="true">
			<path d="M8 1.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13Zm0 0c-1.8 1.2-2.8 3.4-2.8 6.5s1 5.3 2.8 6.5m0-13c1.8 1.2 2.8 3.4 2.8 6.5s-1 5.3-2.8 6.5M1.7 6h12.6M1.7 10h12.6" />
		</svg>
		<span class="locale-code" dir={activeRtl ? 'rtl' : undefined}>{activeCode}</span>
		<svg class="locale-chevron" viewBox="0 0 16 16" aria-hidden="true">
			<path d="m4 6 4 4 4-4" />
		</svg>
	</button>

	{#if open}
		<div
			bind:this={panelElement}
			class="locale-panel"
			class:positioned
			id={panelId}
			role="listbox"
			aria-label={t('admin.locale')}
		>
			{#each locale.locales as option, index (option.code)}
				<button
					type="button"
					class="locale-option"
					class:selected={option.code === activeCode}
					class:active={index === activeIndex}
					role="option"
					aria-selected={option.code === activeCode}
					dir={option.rtl ? 'rtl' : undefined}
					tabindex="-1"
					onclick={() => select(option.code)}
					onmouseenter={() => (activeIndex = index)}
				>
					<span>{visibleLabel(option.code, option.label)}</span>
					{#if option.code === activeCode}
						<svg class="locale-check" viewBox="0 0 16 16" aria-hidden="true">
							<path d="m3.5 8.5 3 3 6-7" />
						</svg>
					{/if}
				</button>
			{/each}
		</div>
	{/if}
</div>

<style>
	.locale-selector {
		display: inline-flex;
		margin-right: var(--base);
	}

	.locale-trigger {
		display: inline-flex;
		align-items: center;
		gap: 0.3rem;
		padding: 0.25rem 0.45rem;
		border: 1px solid var(--admin-border);
		border-radius: var(--admin-radius-sm);
		background: transparent;
		color: var(--admin-fg-muted);
		font-size: 13px;
		line-height: 1.4;
		cursor: pointer;
	}

	.locale-trigger:hover {
		background: var(--theme-elevation-100);
		color: var(--admin-fg);
	}

	.locale-globe {
		width: 14px;
		height: 14px;
		fill: none;
		stroke: currentColor;
		stroke-width: 1.2;
		stroke-linecap: round;
		stroke-linejoin: round;
	}

	.locale-code {
		color: var(--admin-fg);
		font-weight: 600;
		white-space: nowrap;
	}

	.locale-chevron {
		width: 14px;
		height: 14px;
		fill: none;
		stroke: currentColor;
		stroke-width: 1.5;
		stroke-linecap: round;
		stroke-linejoin: round;
		transition: transform 120ms ease;
	}

	.locale-trigger[aria-expanded='true'] .locale-chevron {
		transform: rotate(180deg);
	}

	.locale-panel {
		position: fixed;
		top: 0;
		left: 0;
		z-index: 80;
		display: flex;
		flex-direction: column;
		min-width: 9rem;
		padding: 4px;
		border: 1px solid var(--admin-border);
		border-radius: 6px;
		background: var(--admin-bg);
		box-shadow: 0 8px 24px rgb(0 0 0 / 12%);
		visibility: hidden;
	}

	.locale-panel.positioned {
		visibility: visible;
	}

	.locale-option {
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
		text-align: start;
		cursor: pointer;
	}

	.locale-option:hover,
	.locale-option.active {
		background: var(--theme-elevation-100);
		color: var(--admin-fg);
	}

	.locale-option.selected {
		color: var(--admin-fg);
		font-weight: 600;
	}

	.locale-check {
		width: 14px;
		height: 14px;
		fill: none;
		stroke: currentColor;
		stroke-width: 1.5;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
</style>
