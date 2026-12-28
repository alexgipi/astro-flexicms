<script lang="ts">
	import { onDestroy } from 'svelte';
	import { autoUpdate, computePosition, flip, offset, shift } from '@floating-ui/dom';
	import { provideTranslation } from '../../svelte-i18n.svelte';
	import type { AdminI18nClientConfig } from '../../i18n';
	import type { AdminLocaleClientConfig } from '../../localization';
	import { JSONTreeViewer } from '@flexicms/json-tree-viewer';
	import type { DocumentEndpointTarget } from '../../lib/admin/document-endpoints';
	import { buildApiViewUrl } from '../../lib/admin/api-view';
	import CheckboxField from './CheckboxField.svelte';
	import SelectField from './SelectField.svelte';
	import TextField from './TextField.svelte';

	interface Props {
		target: DocumentEndpointTarget;
		origin: string;
		draftsEnabled: boolean;
		localeConfig: AdminLocaleClientConfig | null;
		initialLocale: string;
		defaultDepth: number;
		initialJson: unknown;
		i18n: AdminI18nClientConfig;
	}

	let {
		target,
		origin,
		draftsEnabled,
		localeConfig,
		initialLocale,
		defaultDepth,
		initialJson,
		i18n,
	}: Props = $props();

	const translation = provideTranslation(i18n);
	const { t } = translation;

	let draft = $state(false);
	let authenticated = $state(true);
	let locale = $state(initialLocale);
	let depthInput = $state(String(defaultDepth));
	let fullscreen = $state(false);
	let loading = $state(false);
	let copied = $state(false);
	let json = $state.raw<unknown>(initialJson);

	let copyButtonEl: HTMLButtonElement | undefined = $state();
	let copyTooltipEl: HTMLDivElement | undefined = $state();
	let copyHoverTooltipVisible = $state(false);
	let copyKeyboardFocused = $state(false);
	let copyTooltipPositioned = $state(false);
	let copyTooltipPlacement = $state<'top' | 'bottom' | 'left' | 'right'>('top');
	let copyPointerInside = false;
	let copyHoverTimer: ReturnType<typeof setTimeout> | undefined;
	let copyResetTimer: ReturnType<typeof setTimeout> | undefined;
	let requestController: AbortController | null = null;
	let hydrated = false;
	const copyTooltipId = $props.id();
	const COPY_TOOLTIP_DELAY_MS = 500;
	const COPY_RESET_AFTER_CLICK_MS = 1500;

	const copyTooltipVisible = $derived(
		copyHoverTooltipVisible || copyKeyboardFocused || copied,
	);
	const copyTooltipLabel = $derived(
		copied ? t('general.copied') : t('queryInspector.copy'),
	);

	const localeOptions = $derived(
		(localeConfig?.locales ?? []).map((option) => ({
			label: option.code,
			value: option.code,
		})),
	);

	const depth = $derived.by(() => {
		const parsed = Number(depthInput);
		return Number.isInteger(parsed) && parsed >= 0 ? parsed : defaultDepth;
	});

	const urls = $derived(
		buildApiViewUrl(target, origin, {
			depth,
			draft,
			locale: localeConfig ? locale : '',
			trash: false,
		}),
	);

	async function loadJson(url: string, withAuthentication: boolean) {
		requestController?.abort();
		const controller = new AbortController();
		requestController = controller;
		loading = true;
		try {
			const response = await fetch(url, {
				credentials: withAuthentication ? 'include' : 'omit',
				headers: { Accept: 'application/json' },
				signal: controller.signal,
			});
			const text = await response.text();
			let payload: unknown = null;
			if (text) {
				try {
					payload = JSON.parse(text);
				} catch {
					payload = { error: text };
				}
			}
			if (!controller.signal.aborted) json = payload;
		} catch (error) {
			if (error instanceof DOMException && error.name === 'AbortError') return;
			if (!controller.signal.aborted) {
				json = { error: error instanceof Error ? error.message : String(error) };
			}
		} finally {
			if (requestController === controller) {
				requestController = null;
				loading = false;
			}
		}
	}

	$effect(() => {
		const url = urls.path;
		const withAuthentication = authenticated;
		if (!hydrated) {
			hydrated = true;
			return;
		}
		void loadJson(url, withAuthentication);
	});

	$effect(() => {
		if (!copyTooltipVisible) {
			copyTooltipPositioned = false;
			return;
		}
		const reference = copyButtonEl;
		const floating = copyTooltipEl;
		if (!reference || !floating) return;
		return autoUpdate(reference, floating, () => {
			void computePosition(reference, floating, {
				placement: 'top',
				strategy: 'fixed',
				middleware: [offset(8), flip({ padding: 8 }), shift({ padding: 8 })],
			}).then(({ x, y, placement }) => {
				floating.style.left = `${x}px`;
				floating.style.top = `${y}px`;
				copyTooltipPlacement = placement.split('-')[0] as typeof copyTooltipPlacement;
				copyTooltipPositioned = true;
			});
		});
	});

	function handleCopyFocus(event: FocusEvent) {
		const target = event.currentTarget as HTMLElement | null;
		if (target?.matches(':focus-visible')) copyKeyboardFocused = true;
	}

	function handleCopyMouseEnter() {
		copyPointerInside = true;
		if (copyHoverTimer) clearTimeout(copyHoverTimer);
		copyHoverTimer = setTimeout(() => {
			copyHoverTimer = undefined;
			if (copyPointerInside) copyHoverTooltipVisible = true;
		}, COPY_TOOLTIP_DELAY_MS);
	}

	function handleCopyMouseLeave() {
		copyPointerInside = false;
		if (copyHoverTimer) {
			clearTimeout(copyHoverTimer);
			copyHoverTimer = undefined;
		}
		if (copyResetTimer) {
			clearTimeout(copyResetTimer);
			copyResetTimer = undefined;
		}
		copyHoverTooltipVisible = false;
		copied = false;
	}

	async function copyUrl() {
		try {
			await navigator.clipboard.writeText(urls.absoluteUrl);
			copied = true;
			if (copyHoverTimer) {
				clearTimeout(copyHoverTimer);
				copyHoverTimer = undefined;
			}
			if (copyResetTimer) {
				clearTimeout(copyResetTimer);
				copyResetTimer = undefined;
			}
			// Mientras el cursor siga sobre el botón se mantiene «Copied»; al
			// salir se limpia. Para click de teclado/táctil hay un reset.
			if (!copyPointerInside) {
				copyResetTimer = setTimeout(() => {
					copied = false;
					copyResetTimer = undefined;
				}, COPY_RESET_AFTER_CLICK_MS);
			}
		} catch {
			// Clipboard access can be unavailable in insecure contexts.
		}
	}

	onDestroy(() => {
		requestController?.abort();
		if (copyHoverTimer) clearTimeout(copyHoverTimer);
		if (copyResetTimer) clearTimeout(copyResetTimer);
	});
</script>

<section
	class="query-inspector gutter--left"
	class:query-inspector--fullscreen={fullscreen}
>
	<div class="query-inspector__configuration">
		<div class="query-inspector__api-url">
			<span class="query-inspector__label">
				{t('queryInspector.apiUrl')}
				<button
					bind:this={copyButtonEl}
					type="button"
					class="copy-to-clipboard"
					aria-label={copyTooltipLabel}
					aria-describedby={copyTooltipVisible ? copyTooltipId : undefined}
					onmouseenter={handleCopyMouseEnter}
					onmouseleave={handleCopyMouseLeave}
					onfocus={handleCopyFocus}
					onblur={() => (copyKeyboardFocused = false)}
					onclick={copyUrl}
				>
					<svg
						class="icon icon--copy"
						viewBox="0 0 20 20"
						xmlns="http://www.w3.org/2000/svg"
						aria-hidden="true"
					>
						<path
							class="stroke"
							d="M4.66666 12.6667C3.93333 12.6667 3.33333 12.0667 3.33333 11.3333V4.66668C3.33333 3.93334 3.93333 3.33334 4.66666 3.33334H11.3333C12.0667 3.33334 12.6667 3.93334 12.6667 4.66668M8.66666 7.33334H15.3333C16.0697 7.33334 16.6667 7.9303 16.6667 8.66668V15.3333C16.6667 16.0697 16.0697 16.6667 15.3333 16.6667H8.66666C7.93028 16.6667 7.33333 16.0697 7.33333 15.3333V8.66668C7.33333 7.9303 7.93028 7.33334 8.66666 7.33334Z"
							stroke-linecap="square"
						></path>
					</svg>
				</button>
				{#if copyTooltipVisible}
					<div
						bind:this={copyTooltipEl}
						id={copyTooltipId}
						class="query-inspector__copy-tooltip"
						class:query-inspector__copy-tooltip--positioned={copyTooltipPositioned}
						data-placement={copyTooltipPlacement}
						role="tooltip"
					>
						{copyTooltipLabel}
					</div>
				{/if}
			</span>
			<a href={urls.absoluteUrl} target="_blank" rel="noopener noreferrer">{urls.absoluteUrl}</a>
		</div>

		<form class="form" novalidate onsubmit={(event) => event.preventDefault()}>
			<div class="query-inspector__form-fields">
				<div class="query-inspector__filter-query-checkboxes">
					{#if draftsEnabled}
						<div class="field-type checkbox">
							<div class="checkbox-input">
								<CheckboxField
									id="field-draft"
									value={draft}
									oninput={(checked) => (draft = checked)}
								/>
								<label class="field-label" for="field-draft">{t('queryInspector.draft')}</label>
							</div>
						</div>
					{/if}
					<div class="field-type checkbox">
						<div class="checkbox-input">
							<CheckboxField
								id="field-authenticated"
								value={authenticated}
								oninput={(checked) => (authenticated = checked)}
							/>
							<label class="field-label" for="field-authenticated">
								{t('queryInspector.authenticated')}
							</label>
						</div>
					</div>
				</div>

				{#if localeConfig && localeOptions.length > 0}
					<div class="field-type select">
						<label class="field-label" for="field-locale">{t('queryInspector.locale')}</label>
						<div class="field-type__wrap">
							<SelectField
								id="field-locale"
								ariaLabel={t('queryInspector.locale')}
								options={localeOptions}
								value={locale}
								placeholder={t('queryInspector.selectValue')}
								oninput={(next) => {
									locale = typeof next === 'string' ? next : '';
								}}
							/>
						</div>
					</div>
				{/if}

				<div class="field-type number">
					<label class="field-label" for="field-depth">{t('queryInspector.depth')}</label>
					<div class="field-type__wrap">
						<TextField
							id="field-depth"
							inputType="number"
							min={0}
							max={10}
							step={1}
							bind:value={depthInput}
						/>
					</div>
				</div>
			</div>
		</form>
	</div>

	<div class="query-inspector__results-wrapper">
		<div class="query-inspector__toggle-fullscreen-button-container">
			<button
				type="button"
				class="query-inspector__toggle-fullscreen-button"
				aria-label={t('queryInspector.toggleFullscreen')}
				onclick={() => (fullscreen = !fullscreen)}
			>
				{#if fullscreen}
					<svg
						class="minimize-maximize minimize-maximize--maximized"
						height="20"
						stroke="currentColor"
						viewBox="0 0 20 20"
						width="20"
						xmlns="http://www.w3.org/2000/svg"
						aria-hidden="true"
					>
						<path
							d="M7.33333 4V6C7.33333 6.35362 7.19286 6.69276 6.94281 6.94281C6.69276 7.19286 6.35362 7.33333 6 7.33333H4M16 7.33333H14C13.6464 7.33333 13.3072 7.19286 13.0572 6.94281C12.8071 6.69276 12.6667 6.35362 12.6667 6V4M4 12.6667H6C6.35362 12.6667 6.69276 12.8071 6.94281 13.0572C7.19286 13.3072 7.33333 13.6464 7.33333 14V16M12.6667 16V14C12.6667 13.6464 12.8071 13.3072 13.0572 13.0572C13.3072 12.8071 13.6464 12.6667 14 12.6667H16"
						></path>
					</svg>
				{:else}
					<svg
						class="minimize-maximize minimize-maximize--minimized"
						height="20"
						stroke="currentColor"
						viewBox="0 0 20 20"
						width="20"
						xmlns="http://www.w3.org/2000/svg"
						aria-hidden="true"
					>
						<path
							d="M7.33333 4H5.33333C4.97971 4 4.64057 4.14048 4.39052 4.39052C4.14048 4.64057 4 4.97971 4 5.33333V7.33333M16 7.33333V5.33333C16 4.97971 15.8595 4.64057 15.6095 4.39052C15.3594 4.14048 15.0203 4 14.6667 4H12.6667M4 12.6667V14.6667C4 15.0203 4.14048 15.3594 4.39052 15.6095C4.64057 15.8595 4.97971 16 5.33333 16H7.33333M12.6667 16H14.6667C15.0203 16 15.3594 15.8595 15.6095 15.6095C15.8595 15.3594 16 15.0203 16 14.6667V12.6667"
						></path>
					</svg>
				{/if}
			</button>
		</div>
		<div class="query-inspector__results" aria-busy={loading}>
			<JSONTreeViewer json={json} />
		</div>
	</div>
</section>
