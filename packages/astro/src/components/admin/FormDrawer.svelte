<script lang="ts">
	import { tick } from 'svelte';
	import { getTranslation } from '../../svelte-i18n.svelte';
	import { toast } from 'svelte-sonner';
	import DocForm from './DocForm.svelte';
	import BulkUploadForm from './BulkUploadForm.svelte';
	import type { FormDrawerOpenRequest, FormDrawerRequest, RelatedFormResponse } from '@flexicms/core/admin/form-drawer';
	import type { AdminLocaleClientConfig } from '../../localization';
	import { resolveConfiguredLabel } from '@flexicms/core/flexi/labels';

	let { request, onClose, localeConfig = null }: { request: FormDrawerOpenRequest | null; onClose: () => void; localeConfig?: AdminLocaleClientConfig | null } = $props();
	const translation = getTranslation();
	const { t } = translation;
	const relatedCollectionLabel = $derived(form ? resolveConfiguredLabel(form.label, translation.i18n.language, translation.i18n.fallbackLanguage, form.slug) : '');

	let activeRequest = $state<FormDrawerOpenRequest | null>(null);
	let isOpen = $state(false);
	let form = $state<RelatedFormResponse | null>(null);
	let loading = $state(false);
	let error = $state('');
	let closeButton: HTMLButtonElement | undefined = $state();
	let panel: HTMLElement | undefined = $state();
	let generation = 0;

	function serverRequest(value: FormDrawerOpenRequest): FormDrawerRequest {
		const {
			callbacks: _callbacks,
			returnFocus: _returnFocus,
			initialFiles: _initialFiles,
			bulkUpload: _bulkUpload,
			...body
		} = value;
		return body;
	}

	function errorMessage(payload: unknown, status: number): string {
		if (payload && typeof payload === 'object') {
			const data = payload as Record<string, unknown>;
			if (typeof data.error === 'string') return data.error;
			if (Array.isArray(data.errors)) {
				const first = data.errors[0] as Record<string, unknown> | undefined;
				if (typeof first?.message === 'string') return first.message;
			}
		}
		return t('form.relatedFormError', { status });
	}

	async function fetchForm(value: FormDrawerOpenRequest, signal?: AbortSignal): Promise<RelatedFormResponse> {
		const response = await fetch('/api/admin/related-form', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			signal,
			body: JSON.stringify(serverRequest(value)),
		});
		const payload: unknown = await response.json().catch(() => null);
		if (!response.ok) throw new Error(errorMessage(payload, response.status));
		return payload as RelatedFormResponse;
	}

	$effect(() => {
		const current = request;
		if (!current) {
			isOpen = false;
			activeRequest = null;
			form = null;
			error = '';
			loading = false;
			return;
		}
		const controller = new AbortController();
		const currentGeneration = ++generation;
		isOpen = true;
		activeRequest = current;
		form = null;
		error = '';
		loading = true;
		void fetchForm(current, controller.signal)
			.then(async (result) => {
				if (controller.signal.aborted || currentGeneration !== generation) return;
				form = result;
				await tick();
				closeButton?.focus();
			})
			.catch((cause: unknown) => {
				if (!controller.signal.aborted && currentGeneration === generation) {
					error = cause instanceof Error ? cause.message : t('form.relatedFormFailed');
				}
			})
			.finally(() => {
				if (!controller.signal.aborted && currentGeneration === generation) loading = false;
			});
		return () => controller.abort();
	});

	$effect(() => {
		if (!request || !isOpen || typeof document === 'undefined') return;
		const previousOverflow = document.body.style.overflow;
		document.body.style.overflow = 'hidden';
		return () => { document.body.style.overflow = previousOverflow; };
	});

	function close() {
		const returnFocus = activeRequest?.returnFocus;
		activeRequest?.callbacks?.onClosed?.();
		isOpen = false;
		form = null;
		activeRequest = null;
		error = '';
		loading = false;
		onClose();
		void tick().then(() => returnFocus?.focus());
	}

	function handleKeydown(event: KeyboardEvent) {
		event.stopPropagation();
		if (event.key === 'Escape') {
			event.preventDefault();
			close();
			return;
		}
		if (event.key !== 'Tab' || !panel) return;
		const focusable = [...panel.querySelectorAll<HTMLElement>(
			'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])',
		)].filter((element) => element.offsetParent !== null);
		if (focusable.length === 0) {
			event.preventDefault();
			closeButton?.focus();
			return;
		}
		const first = focusable[0];
		const last = focusable[focusable.length - 1];
		if (event.shiftKey && document.activeElement === first) {
			event.preventDefault();
			last.focus();
		} else if (!event.shiftKey && document.activeElement === last) {
			event.preventDefault();
			first.focus();
		}
	}

	async function handleCreated(doc: Record<string, unknown>, action: string) {
		const current = activeRequest;
		if (!current) return;
		if (form?.draftsEnabled && action === 'draft' && doc.id !== undefined && doc.id !== null) {
			const editRequest: FormDrawerOpenRequest = {
				...current,
				action: 'edit',
				targetId: String(doc.id),
			};
			loading = true;
			error = '';
			try {
				const nextForm = await fetchForm(editRequest);
				activeRequest = editRequest;
				form = nextForm;
				current.callbacks?.onCreated?.(doc, action);
				toast.success(t('notifications.draftSaved'));
				await tick();
				closeButton?.focus();
			} catch (cause) {
				error = cause instanceof Error ? cause.message : t('form.draftLoadFailed');
			} finally {
				loading = false;
			}
			return;
		}
		current.callbacks?.onCreated?.(doc, action);
		toast.success(t('notifications.created'));
		close();
	}

	function handleSaved(doc: Record<string, unknown>, action: string) {
		activeRequest?.callbacks?.onSaved?.(doc, action);
	}

	function handleBulkCreated(docs: Record<string, unknown>[], action: string) {
		const current = activeRequest;
		if (!current) return;
		if (current.callbacks?.onCreatedMany) current.callbacks.onCreatedMany(docs, action);
		else for (const doc of docs) current.callbacks?.onCreated?.(doc, action);
		toast.success(t('notifications.created'));
		close();
	}

	function handleDeleted(id: string) {
		activeRequest?.callbacks?.onDeleted?.(id);
		close();
	}

	async function handleDuplicated(doc: Record<string, unknown>) {
		const current = activeRequest;
		const id = doc.id;
		if (!current || id === undefined || id === null) return;
		const editRequest: FormDrawerOpenRequest = { ...current, action: 'edit', targetId: String(id) };
		loading = true;
		error = '';
		try {
			form = await fetchForm(editRequest);
			activeRequest = editRequest;
			current.callbacks?.onDuplicated?.(doc);
			await tick();
			closeButton?.focus();
		} catch (cause) {
			error = cause instanceof Error ? cause.message : t('form.duplicateOpenFailed');
		} finally {
			loading = false;
		}
	}
</script>

{#if request && isOpen}
	<div class="fd-layer">
		<button type="button" class="fd-backdrop" aria-label={t('fields.closeRelatedForm')} onclick={close}></button>
		<section
			bind:this={panel}
			class="fd-panel"
			role="dialog"
			aria-modal="true"
			aria-label={form ? `${form.mode === 'edit' ? t('fields.editDocument') : t('admin.create')} ${relatedCollectionLabel}` : t('fields.relatedForm')}
			onkeydown={handleKeydown}
		>
		<button bind:this={closeButton} type="button" class="fd-close" aria-label={t('general.close')} onclick={close}>×</button>
			{#if loading}
				<!-- loading indicator removed: form renders once data arrives -->
			{:else if error}
				<div class="fd-error" role="alert">
					<p>{error}</p>
					<button type="button" onclick={close}>{t('general.close')}</button>
				</div>
			{:else if form && activeRequest}
				{#key `${form.slug}:${form.mode}:${String(form.initial?.id ?? 'new')}`}
				{#if activeRequest.bulkUpload && form.mode === 'create' && form.upload}
					<BulkUploadForm
						slug={form.slug}
						label={form.label}
						pluralLabel={form.pluralLabel}
						fields={form.fields}
						upload={form.upload}
						initialFiles={activeRequest.initialFiles ?? []}
						onCreated={handleBulkCreated}
					/>
				{:else}
				<DocForm
					slug={form.slug}
					label={form.label}
					mode={form.mode}
					localeConfig={localeConfig}
					useAsTitle={form.useAsTitle}
					fields={form.fields}
					initial={form.initial}
					upload={form.upload}
					isAuth={form.isAuth}
					verifyEnabled={form.verifyEnabled}
					canSave={form.canSave}
					canDelete={form.canDelete}
					canDuplicate={form.canDuplicate}
					versionsHref={form.versionsHref}
					versionsCount={form.versionsCount}
					draftsEnabled={form.draftsEnabled}
					draftsValidate={form.draftsValidate}
					autosaveOptions={form.autosaveOptions}
					revertVersionId={form.revertVersionId}
					generate={form.generate}
					variantOptionsInitial={form.variantOptionsInitial}
					initialFile={activeRequest?.initialFiles?.[0] ?? null}
					embedded
					onClose={close}
					onCreated={handleCreated}
					onSaved={handleSaved}
					onDeleted={handleDeleted}
					onDuplicated={handleDuplicated}
				/>
				{/if}
				{/key}
			{/if}
		</section>
	</div>
{/if}

<style>
	.fd-layer { position: fixed; z-index: 1200; inset: 0; display: flex; justify-content: flex-end; }
	.fd-backdrop { position: absolute; inset: 0; width: 100%; height: 100%; border: 0; background: rgb(0 0 0 / 12%); cursor: default; }
	.fd-panel { position: relative; z-index: 1; width: min(100% - 3.75rem, 120rem); height: 100%; overflow: auto; background: var(--admin-bg); color: var(--admin-fg); box-shadow: -0.5rem 0 2rem rgb(0 0 0 / 16%); }
	.fd-close { position: absolute; z-index: 3; top: 1.25rem; right: 1.5rem; display: grid; place-items: center; width: 2.25rem; height: 2.25rem; padding: 0; border: 0; border-radius: 50%; background: transparent; color: var(--admin-fg); font-size: 1.8rem; line-height: 1; cursor: pointer; }
	.fd-close:hover { background: var(--admin-bg-subtle); }
	.fd-close:focus-visible, .fd-error button:focus-visible { outline: 2px solid var(--admin-accent); outline-offset: 2px; }
	.fd-status, .fd-error { margin: 6rem auto; width: min(36rem, calc(100% - 2rem)); color: var(--admin-fg-muted); }
	.fd-error { color: var(--admin-danger, #cf222e); }
	.fd-error button { padding: var(--admin-space-2) var(--admin-space-3); border: 1px solid var(--admin-border); border-radius: var(--admin-radius-sm); background: var(--admin-bg); color: var(--admin-fg); cursor: pointer; }
	@media (max-width: 40rem) {
		.fd-panel { width: 100%; }
		.fd-close { top: 0.75rem; right: 0.75rem; }
	}
	@media (prefers-reduced-motion: reduce) { .fd-panel { scroll-behavior: auto; } }
</style>
