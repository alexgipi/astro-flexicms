<script lang="ts">
	import { tick } from 'svelte';
	import type { FormFieldMeta } from '@flexicms/core/admin/form-meta';
	import { resolveConfiguredLabel } from '@flexicms/core/flexi/labels';
	import type {
		FieldAiActionDescriptor,
		FieldAiActionInputDescriptor,
		FieldAiActionResult,
	} from '@flexicms/ai';
	import { getTranslation } from '../../../svelte-i18n.svelte';
	import { getDocFormBridge } from '../../../lib/admin-docform-bridge';
	import {
		applyFieldAiValue,
		getFieldAiSnapshot,
	} from '../../../lib/admin-field-ai-bridge';
	import {
		buildFieldAiRequest,
		fieldAiTargetFromBridge,
		runFieldAiAction,
	} from '../../../lib/admin-field-ai-client';

	interface Props {
		field: FormFieldMeta;
		path: string;
		value?: unknown;
		data?: Record<string, unknown>;
		sibling?: Record<string, unknown>;
		mode?: 'create' | 'edit';
		disabled?: boolean;
	}

	let {
		field,
		path,
		value = undefined,
		data = {},
		sibling = {},
		mode = 'edit',
		disabled = false,
	}: Props = $props();

	const translation = getTranslation();
	const { t } = translation;

	type Status = 'idle' | 'input' | 'running' | 'review' | 'message' | 'error';

	let rootEl: HTMLDivElement | undefined = $state();
	let triggerEl: HTMLButtonElement | undefined = $state();
	let menuOpen = $state(false);
	let status = $state<Status>('idle');
	let activeAction = $state<FieldAiActionDescriptor | null>(null);
	let inputs = $state<Record<string, unknown>>({});
	let inputError = $state('');
	let delta = $state('');
	let result = $state<FieldAiActionResult | null>(null);
	let message = $state('');
	let errorText = $state('');
	let snapshotRevision = $state('');
	let snapshotBefore: unknown = $state(undefined);
	let abortController: AbortController | null = null;
	let panelEl: HTMLDivElement | undefined = $state();

	const actions = $derived(
		(field.ai?.actions ?? []).filter((action) => action.scopes.includes('field')),
	);
	const showTrigger = $derived(
		!disabled &&
			field.type !== 'richText' &&
			field.admin?.readOnly !== true &&
			field.readOnly !== true &&
			actions.length > 0,
	);
	const popoverOpen = $derived(status !== 'idle' && activeAction !== null);
	const actionLabel = $derived(
		activeAction
			? resolveConfiguredLabel(
					activeAction.label,
					translation.i18n.language,
					translation.i18n.fallbackLanguage,
					activeAction.id,
				)
			: '',
	);

	function resolveLabel(label: unknown, fallback: string): string {
		return resolveConfiguredLabel(
			label as never,
			translation.i18n.language,
			translation.i18n.fallbackLanguage,
			fallback,
		);
	}

	function resetState() {
		abortController?.abort();
		abortController = null;
		status = 'idle';
		activeAction = null;
		inputs = {};
		inputError = '';
		delta = '';
		result = null;
		message = '';
		errorText = '';
		snapshotRevision = '';
		snapshotBefore = undefined;
	}

	function closeAll(focusTrigger = false) {
		menuOpen = false;
		resetState();
		if (focusTrigger) {
			void tick().then(() => triggerEl?.focus());
		}
	}

	function defaultInputs(action: FieldAiActionDescriptor): Record<string, unknown> {
		const next: Record<string, unknown> = {};
		const bridge = getDocFormBridge();
		const activeLocale = bridge?.getLocale?.();
		for (const input of action.input ?? []) {
			if (input.defaultValue !== undefined) {
				next[input.name] = input.defaultValue;
				continue;
			}
			if (action.id === 'translate' && input.name === 'locale') {
				const options = input.options ?? [];
				const preferred =
					options.find((option) => option.value !== activeLocale) ?? options[0];
				if (preferred) next[input.name] = preferred.value;
				continue;
			}
			if (input.type === 'boolean') next[input.name] = false;
			else next[input.name] = '';
		}
		return next;
	}

	function startAction(action: FieldAiActionDescriptor) {
		menuOpen = false;
		resetState();
		activeAction = action;
		inputs = defaultInputs(action);
		if (action.input && action.input.length > 0) {
			status = 'input';
			void tick().then(() => {
				const first = panelEl?.querySelector<HTMLElement>(
					'input, textarea, select',
				);
				first?.focus();
			});
		} else {
			void executeAction();
		}
	}

	function setInputValue(name: string, next: unknown) {
		inputs = { ...inputs, [name]: next };
		if (inputError) inputError = '';
	}

	function collectInputs(action: FieldAiActionDescriptor): Record<string, unknown> | null {
		const out: Record<string, unknown> = {};
		for (const input of action.input ?? []) {
			const raw = inputs[input.name];
			const empty =
				raw === undefined ||
				raw === null ||
				(typeof raw === 'string' && raw.trim() === '');
			if (empty) {
				if (input.required) {
					inputError = `${t('fieldAi.required')} (${resolveLabel(input.label, input.name)})`;
					return null;
				}
				continue;
			}
			if (input.type === 'number') {
				const numeric = typeof raw === 'number' ? raw : Number(raw);
				if (!Number.isFinite(numeric)) {
					inputError = `${resolveLabel(input.label, input.name)}: number`;
					return null;
				}
				out[input.name] = numeric;
				continue;
			}
			if (input.type === 'boolean') {
				out[input.name] = raw === true;
				continue;
			}
			out[input.name] = typeof raw === 'string' ? raw : String(raw);
		}
		return out;
	}

	async function executeAction() {
		const action = activeAction;
		if (!action) return;
		const input = collectInputs(action);
		if (!input) return;
		const snap = getFieldAiSnapshot(path);
		if (!snap) {
			status = 'error';
			errorText = t('fieldAi.error');
			return;
		}
		const request = buildFieldAiRequest({
			fieldPath: path,
			actionId: action.id,
			mode: 'field',
			target: fieldAiTargetFromBridge(),
			fieldValue: snap.value,
			input,
		});
		if (!request) {
			status = 'error';
			errorText = t('fieldAi.error');
			return;
		}
		snapshotRevision = request.snapshot.revision;
		snapshotBefore = snap.value;
		status = 'running';
		delta = '';
		result = null;
		message = '';
		errorText = '';
		const controller = new AbortController();
		abortController = controller;
		try {
			const outcome = await runFieldAiAction({
				fieldPath: request.fieldPath,
				actionId: request.actionId,
				mode: request.mode,
				target: request.target,
				snapshot: request.snapshot,
				...(request.input ? { input: request.input } : {}),
				signal: controller.signal,
				onDelta: (text) => {
					if (!controller.signal.aborted) delta += text;
				},
			});
			if (controller.signal.aborted) return;
			delta = '';
			if (outcome.kind === 'message') {
				result = outcome;
				message = outcome.message;
				status = 'message';
				return;
			}
			result = outcome;
			status = 'review';
			void tick().then(() => {
				panelEl
					?.querySelector<HTMLElement>('button.fa-accept')
					?.focus();
			});
		} catch (error) {
			if (controller.signal.aborted) {
				status = 'idle';
				return;
			}
			status = 'error';
			errorText =
				error instanceof Error && error.message && error.message !== 'Cancelled.'
					? error.message
					: t('fieldAi.error');
		} finally {
			if (abortController === controller) abortController = null;
		}
	}

	function acceptResult() {
		const outcome = result;
		if (!outcome || outcome.kind === 'message') return;
		if (outcome.kind !== 'replace') {
			status = 'error';
			errorText = t('fieldAi.error');
			return;
		}
		let nextValue: unknown;
		if (Object.prototype.hasOwnProperty.call(outcome, 'value') && outcome.value !== undefined) {
			nextValue = outcome.value;
		} else if (field.type === 'richText') {
			nextValue = outcome.markdown ?? outcome.text;
		} else {
			nextValue = outcome.text ?? outcome.markdown;
		}
		if (nextValue === undefined) {
			status = 'error';
			errorText = t('fieldAi.error');
			return;
		}
		const applied = applyFieldAiValue(path, nextValue, snapshotRevision);
		if ('conflict' in applied) {
			status = 'error';
			errorText = t('fieldAi.conflict');
			return;
		}
		if (!applied.applied) {
			status = 'error';
			errorText = applied.error || t('fieldAi.error');
			return;
		}
		closeAll(true);
	}

	function discardResult() {
		abortController?.abort();
		abortController = null;
		status = 'idle';
		activeAction = null;
		result = null;
		message = '';
		errorText = '';
		delta = '';
		inputs = {};
		void tick().then(() => triggerEl?.focus());
	}

	function cancelRunning() {
		abortController?.abort();
		abortController = null;
		status = 'idle';
		activeAction = null;
		delta = '';
		void tick().then(() => triggerEl?.focus());
	}

	$effect(() => {
		if (typeof document === 'undefined') return;
		if (!menuOpen && !popoverOpen) return;
		const onPointerDown = (event: PointerEvent) => {
			const target = event.target;
			if (rootEl && target instanceof Node && rootEl.contains(target)) return;
			if (status === 'running') return;
			closeAll(false);
		};
		document.addEventListener('pointerdown', onPointerDown, true);
		return () => document.removeEventListener('pointerdown', onPointerDown, true);
	});

	function handleKeydown(event: KeyboardEvent) {
		if (event.key !== 'Escape') return;
		event.preventDefault();
		if (status === 'running') cancelRunning();
		else closeAll(true);
	}

	function inputValue(name: string): string {
		const value = inputs[name];
		return value === undefined || value === null ? '' : String(value);
	}

	const beforeText = $derived.by(() => {
		if (typeof snapshotBefore === 'string') return snapshotBefore;
		if (snapshotBefore === undefined || snapshotBefore === null) return '';
		try {
			return JSON.stringify(snapshotBefore, null, 2).slice(0, 4000);
		} catch {
			return String(snapshotBefore);
		}
	});

	const afterText = $derived.by(() => {
		const outcome = result;
		if (!outcome || outcome.kind === 'message') return '';
		if (outcome.kind === 'replace') {
			if (outcome.text !== undefined) return outcome.text;
			if (outcome.markdown !== undefined) return outcome.markdown;
			try {
				return JSON.stringify(outcome.value ?? null, null, 2).slice(0, 4000);
			} catch {
				return String(outcome.value ?? '');
			}
		}
		if (outcome.kind === 'insert_after') return outcome.markdown;
		try {
			return JSON.stringify(outcome.operations, null, 2).slice(0, 4000);
		} catch {
			return '';
		}
	});

	function inputElementId(input: FieldAiActionInputDescriptor): string {
		return `fa-${path.replace(/[^a-zA-Z0-9_-]/g, '-')}-${activeAction?.id ?? 'a'}-${input.name}`;
	}
</script>

<svelte:window onkeydown={handleKeydown} />

{#if showTrigger}
	<div
		class="fa"
		bind:this={rootEl}
		data-field-ai-path={path}
	>
		<button
			type="button"
			class="fa-trigger"
			bind:this={triggerEl}
			aria-label={t('fieldAi.open')}
			title={t('fieldAi.open')}
			aria-haspopup="menu"
			aria-expanded={menuOpen || popoverOpen}
			onclick={() => {
				if (menuOpen || popoverOpen) closeAll(false);
				else menuOpen = true;
			}}
		>
			<span class="fa-trigger-icon" aria-hidden="true">✦</span>
		</button>

		{#if menuOpen && status === 'idle'}
			<div class="fa-menu" role="menu" aria-label={t('fieldAi.open')}>
				{#each actions as action (action.id)}
					<button
						type="button"
						role="menuitem"
						class="fa-menu-item"
						onclick={() => startAction(action)}
					>
						<span class="fa-menu-label">
							{resolveLabel(action.label, action.id)}
						</span>
						{#if action.description}
							<span class="fa-menu-description">{action.description}</span>
						{/if}
					</button>
				{/each}
			</div>
		{/if}

		{#if popoverOpen}
			<div
				class="fa-panel"
				bind:this={panelEl}
				role={status === 'input' ? 'dialog' : undefined}
				aria-label={actionLabel}
				aria-live="polite"
			>
				<div class="fa-panel-header">
					<strong class="fa-panel-title">{actionLabel}</strong>
					<button
						type="button"
						class="fa-close"
						aria-label={t('fieldAi.close')}
						onclick={() => {
							if (status === 'running') cancelRunning();
							else closeAll(true);
						}}
					>
						×
					</button>
				</div>

				{#if status === 'input' && activeAction?.input}
					<div class="fa-inputs">
						{#each activeAction.input as input (input.name)}
							{@const id = inputElementId(input)}
							{#if input.type === 'boolean'}
								<label class="fa-checkbox" for={id}>
									<input
										id={id}
										type="checkbox"
										checked={inputs[input.name] === true}
										onchange={(event) =>
											setInputValue(input.name, event.currentTarget.checked)}
									/>
									<span>{resolveLabel(input.label, input.name)}</span>
								</label>
							{:else}
								<label class="fa-input-label" for={id}>
									{resolveLabel(input.label, input.name)}
									{#if input.required}<span class="fa-required">*</span>{/if}
								</label>
								{#if input.type === 'textarea'}
									<textarea
										id={id}
										class="fa-input"
										rows="3"
										placeholder={input.placeholder ?? ''}
										value={inputValue(input.name)}
										oninput={(event) =>
											setInputValue(input.name, event.currentTarget.value)}
									></textarea>
								{:else if input.type === 'select'}
									<select
										id={id}
										class="fa-input"
										value={inputValue(input.name)}
										onchange={(event) =>
											setInputValue(input.name, event.currentTarget.value)}
									>
										{#if !input.required}
											<option value=""></option>
										{/if}
										{#each input.options ?? [] as option (option.value)}
											<option value={option.value}>
												{resolveLabel(option.label, option.value)}
											</option>
										{/each}
									</select>
								{:else if input.type === 'number'}
									<input
										id={id}
										class="fa-input"
										type="number"
										value={inputValue(input.name)}
										oninput={(event) =>
											setInputValue(input.name, event.currentTarget.value)}
									/>
								{:else}
									<input
										id={id}
										class="fa-input"
										type="text"
										placeholder={input.placeholder ?? ''}
										value={inputValue(input.name)}
										oninput={(event) =>
											setInputValue(input.name, event.currentTarget.value)}
									/>
								{/if}
							{/if}
						{/each}
						{#if inputError}
							<p class="fa-error" role="alert">{inputError}</p>
						{/if}
						<div class="fa-actions">
							<button
								type="button"
								class="fa-generate"
								onclick={() => void executeAction()}
							>
								{t('fieldAi.generate')}
							</button>
							<button
								type="button"
								class="fa-cancel"
								onclick={() => discardResult()}
							>
								{t('fieldAi.cancel')}
							</button>
						</div>
					</div>
				{:else if status === 'running'}
					<div class="fa-running" role="status" aria-live="polite">
						<span class="fa-spinner" aria-hidden="true"></span>
						<span>{t('fieldAi.running')}</span>
					</div>
					{#if delta}
						<div class="fa-preview">
							<span class="fa-preview-title">{t('fieldAi.preview')}</span>
							<pre class="fa-preview-delta" aria-live="polite">{delta}</pre>
						</div>
					{/if}
					<div class="fa-actions">
						<button type="button" class="fa-cancel" onclick={cancelRunning}>
							{t('fieldAi.cancel')}
						</button>
					</div>
				{:else if status === 'review' && result}
					<div class="fa-review">
						<div class="fa-preview">
							<span class="fa-preview-title">{t('fieldAi.preview')}</span>
							<div class="fa-preview-pair">
								<pre class="fa-preview-before">{beforeText}</pre>
								<pre class="fa-preview-after">{afterText}</pre>
							</div>
						</div>
						<div class="fa-actions">
							<button
								type="button"
								class="fa-accept"
								onclick={acceptResult}
							>
								{t('fieldAi.accept')}
							</button>
							<button
								type="button"
								class="fa-discard"
								onclick={discardResult}
							>
								{t('fieldAi.discard')}
							</button>
						</div>
					</div>
				{:else if status === 'message'}
					<p class="fa-message" role="status">{message}</p>
					<div class="fa-actions">
						<button
							type="button"
							class="fa-accept"
							onclick={() => closeAll(true)}
						>
							{t('fieldAi.close')}
						</button>
					</div>
				{:else if status === 'error'}
					<p class="fa-error" role="alert">{errorText}</p>
					<div class="fa-actions">
						<button
							type="button"
							class="fa-cancel"
							onclick={() => closeAll(true)}
						>
							{t('fieldAi.close')}
						</button>
					</div>
				{/if}
			</div>
		{/if}
	</div>
{/if}

<style>
	.fa {
		position: relative;
		display: inline-flex;
		align-items: center;
		flex-shrink: 0;
	}

	.fa-trigger {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 22px;
		height: 22px;
		padding: 0;
		border: 1px solid var(--admin-border, #d0d7de);
		border-radius: 4px;
		background: transparent;
		color: var(--admin-fg-muted, #59636e);
		cursor: pointer;
		font-size: 12px;
		line-height: 1;
	}

	.fa-trigger:hover,
	.fa-trigger:focus-visible {
		color: var(--admin-accent, #0969da);
		border-color: var(--admin-accent, #0969da);
		outline: none;
	}

	.fa-menu,
	.fa-panel {
		position: absolute;
		top: calc(100% + 6px);
		right: 0;
		z-index: 60;
		width: min(320px, 80vw);
		padding: 8px;
		border: 1px solid var(--admin-border, #d0d7de);
		border-radius: 6px;
		background: var(--admin-bg, #fff);
		color: var(--admin-fg, #1f2328);
		box-shadow: 0 4px 18px rgb(0 0 0 / 0.16);
		font-size: 13px;
	}

	.fa-menu {
		display: flex;
		flex-direction: column;
		gap: 2px;
	}

	.fa-menu-item {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 2px;
		width: 100%;
		padding: 6px 8px;
		border: 0;
		border-radius: 4px;
		background: transparent;
		color: inherit;
		font: inherit;
		text-align: left;
		cursor: pointer;
	}

	.fa-menu-item:hover,
	.fa-menu-item:focus-visible {
		background: var(--theme-elevation-100, #f3f4f6);
		outline: none;
	}

	.fa-menu-label {
		font-weight: 500;
	}

	.fa-menu-description {
		font-size: 11px;
		color: var(--admin-fg-muted, #59636e);
	}

	.fa-panel {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	.fa-panel-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
	}

	.fa-panel-title {
		font-size: 13px;
	}

	.fa-close {
		width: 22px;
		height: 22px;
		padding: 0;
		border: 0;
		border-radius: 4px;
		background: transparent;
		color: var(--admin-fg-muted, #59636e);
		cursor: pointer;
		font-size: 16px;
		line-height: 1;
	}

	.fa-close:hover,
	.fa-close:focus-visible {
		background: var(--theme-elevation-100, #f3f4f6);
		outline: none;
	}

	.fa-inputs {
		display: flex;
		flex-direction: column;
		gap: 6px;
	}

	.fa-input-label {
		font-size: 12px;
		color: var(--admin-fg-muted, #59636e);
	}

	.fa-required {
		margin-left: 3px;
		color: var(--theme-error-500, #d1242f);
	}

	.fa-input {
		width: 100%;
		box-sizing: border-box;
		padding: 5px 7px;
		border: 1px solid var(--admin-border, #d0d7de);
		border-radius: 4px;
		background: var(--admin-bg, #fff);
		color: inherit;
		font: inherit;
	}

	.fa-checkbox {
		display: inline-flex;
		align-items: center;
		gap: 6px;
	}

	.fa-actions {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
		justify-content: flex-end;
	}

	.fa-actions button {
		padding: 4px 10px;
		border: 1px solid var(--admin-border, #d0d7de);
		border-radius: 4px;
		background: var(--admin-bg, #fff);
		color: inherit;
		font: inherit;
		cursor: pointer;
	}

	.fa-actions .fa-generate,
	.fa-actions .fa-accept {
		border-color: var(--admin-accent, #0969da);
		color: var(--admin-accent, #0969da);
	}

	.fa-actions button:hover,
	.fa-actions button:focus-visible {
		background: var(--theme-elevation-100, #f3f4f6);
		outline: none;
	}

	.fa-running {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		color: var(--admin-fg-muted, #59636e);
	}

	.fa-spinner {
		width: 12px;
		height: 12px;
		border: 2px solid var(--admin-border, #d0d7de);
		border-top-color: var(--admin-accent, #0969da);
		border-radius: 50%;
		animation: fa-spin 0.8s linear infinite;
	}

	@keyframes fa-spin {
		to {
			transform: rotate(360deg);
		}
	}

	.fa-preview {
		display: flex;
		flex-direction: column;
		gap: 4px;
	}

	.fa-preview-title {
		font-size: 11px;
		text-transform: uppercase;
		letter-spacing: 0.04em;
		color: var(--admin-fg-muted, #59636e);
	}

	.fa-preview-pair {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 6px;
	}

	.fa-preview pre {
		margin: 0;
		max-height: 160px;
		overflow: auto;
		padding: 6px;
		border-radius: 4px;
		background: var(--theme-elevation-50, #f6f8fa);
		font-size: 11px;
		white-space: pre-wrap;
		word-break: break-word;
	}

	.fa-preview-before {
		border-left: 2px solid var(--theme-error-500, #d1242f);
	}

	.fa-preview-after {
		border-left: 2px solid var(--admin-success, #1a7f37);
	}

	.fa-error {
		margin: 0;
		padding: 5px 7px;
		border-radius: 4px;
		background: color-mix(in srgb, var(--theme-error-500, #d1242f) 12%, transparent);
		color: var(--theme-error-700, #a40e26);
		font-size: 12px;
	}

	.fa-message {
		margin: 0;
		font-size: 12px;
		white-space: pre-wrap;
	}
</style>
