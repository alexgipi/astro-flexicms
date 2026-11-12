<script lang="ts">
	import { onMount, setContext } from 'svelte';
	import { provideTranslation } from '../../svelte-i18n.svelte';
	import type { AdminI18nClientConfig } from '../../i18n';
	import { Toaster, toast } from 'svelte-sonner';
	import {
		collectErrors,
		effectiveFields,
		formatDraftValue,
		preserveDraftKeys,
		serializeDraftValue,
		validationFieldErrorsFromResponse,
		type DraftFmt,
	} from '@flexicms/core/admin/field-form';
	import { isSerializedFieldFunction, rehydrateFieldFunction } from '@flexicms/core/flexi/field-functions';
	import type { FormFieldMeta } from '@flexicms/core/admin/form-meta';
	import { isFieldDisabled, isFieldRenderable } from '@flexicms/core/admin/field-access';
	import FieldRenderer from './FieldRenderer.svelte';
	import FormDrawer from './FormDrawer.svelte';
	import type { FormDrawerOpenRequest, OpenFormDrawer } from '@flexicms/core/admin/form-drawer';
	import { AUTOSAVE_REVISION_HEADER } from '@flexicms/core/versions/rest';
	import { adminDocumentStatus, autosaveFingerprint, isUnchangedPublished, shouldScheduleAutosave } from '@flexicms/core/versions/admin-state';

	let {
		i18n,
		slug,
		label,
		fields = [],
		initial = null,
		versionsHref = null,
		versionsCount = 0,
		draftsEnabled = false,
		draftsValidate = false,
		autosaveOptions = { enabled: false, interval: 800, showSaveDraftButton: false },
		revertVersionId = null,
		canUpdate = true,
	}: {
		slug: string;
		label: string;
		fields: FormFieldMeta[];
		initial?: Record<string, unknown> | null;
		versionsHref?: string | null;
		versionsCount?: number;
		draftsEnabled?: boolean;
		draftsValidate?: boolean;
		autosaveOptions?: { enabled: boolean; interval: number; showSaveDraftButton: boolean };
		revertVersionId?: string | null;
		canUpdate?: boolean;
		i18n: AdminI18nClientConfig;
	} = $props();
	const translation = provideTranslation(i18n);
	const { t } = translation;

	setContext('flexicms:ownerGlobal', () => slug);
	let relatedDrawer = $state<FormDrawerOpenRequest | null>(null);
	const openFormDrawer: OpenFormDrawer = (next) => {
		relatedDrawer = {
			...next,
			returnFocus: next.returnFocus ?? (typeof document !== 'undefined' ? document.activeElement as HTMLElement : undefined),
		};
	};
	setContext('flexicms:openFormDrawer', openFormDrawer);

	const fmt: DraftFmt = {
		stringify: stringifyDefault,
		resolveDefault: resolveDefaultValue,
	};

	function stringifyDefault(def: unknown): string {
		if (def === null || def === undefined) return '';
		if (typeof def === 'string') return def;
		try {
			return JSON.stringify(def, null, 2);
		} catch {
			return String(def);
		}
	}

	function resolveDefaultValue(def: unknown): string {
		const value = isSerializedFieldFunction(def)
			? (rehydrateFieldFunction<() => unknown>(def)?.() ?? null)
			: def;
		return stringifyDefault(value);
	}

	function formatDraft(source: Record<string, unknown>): Record<string, unknown> {
		const d: Record<string, unknown> = {};
		for (const field of effectiveFields(fields)) {
			d[field.name] = formatDraftValue(field, source[field.name], 'edit', fmt, true);
		}
		return d;
	}

	let doc = $state<Record<string, unknown>>(initial ?? {});
	let currentVersionsCount = $state(versionsCount);
	let draft = $state<Record<string, unknown>>(formatDraft(doc));
	let error = $state('');
	let message = $state('');
	let fieldErrors = $state<Record<string, string>>({});
	let autosaveReady = $state(false);
	let autosaveStatus = $state<'idle' | 'saving' | 'saved' | 'error'>('idle');
	let lastSavedAt = $state<string | null>(typeof doc.updatedAt === 'string' ? doc.updatedAt : null);
	let activeSave = $state(false);
	let lastAutosaveFingerprint = $state('');
	let lastFailedAutosaveFingerprint = $state('');
	let lastPersistedFingerprint = $state('');
	let lastAutosaveRevision = 0;

	function initDraft() {
		draft = formatDraft(doc);
	}

	function syncDraftFromServer() {
		const serverDraft = formatDraft(doc);
		for (const field of effectiveFields(fields)) {
			draft[field.name] = preserveDraftKeys(field, draft[field.name], serverDraft[field.name]);
		}
	}

	function resetMessage() {
		message = '';
	}

	function toBody(): Record<string, unknown> {
		const body: Record<string, unknown> = {};
		for (const field of effectiveFields(fields)) body[field.name] = serializeDraftValue(field, draft[field.name]);
		return body;
	}

	const publishUnchanged = $derived(
		draftsEnabled && isUnchangedPublished(doc._status, toBody(), lastPersistedFingerprint),
	);

	function nextAutosaveRevision(): number {
		lastAutosaveRevision = Math.max(Date.now() * 1000, lastAutosaveRevision + 1);
		return lastAutosaveRevision;
	}

	async function refreshVersionsCount() {
		if (!versionsHref) return;
		try {
			const response = await fetch(`/api/globals/${encodeURIComponent(slug)}/versions?limit=1`);
			if (!response.ok) return;
			const result: unknown = await response.json();
			if (result && typeof result === 'object' && 'totalDocs' in result &&
				typeof result.totalDocs === 'number') {
				currentVersionsCount = result.totalDocs;
			}
		} catch {
			// A failed count refresh must not turn a successful global save into an error.
		}
	}

	async function load() {
		resetMessage();
		try {
			const res = await fetch(`/api/globals/${slug}${draftsEnabled ? '?draft=true' : ''}`);
			if (!res.ok) throw new Error(`HTTP ${res.status}`);
			doc = (await res.json()) as Record<string, unknown>;
			error = '';
			initDraft();
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
		}
	}

	async function save(action: 'default' | 'draft' | 'publish' | 'unpublish' | 'autosave' = 'default') {
		const saveAction = action === 'default' && draftsEnabled ? 'publish' : action;
		if (activeSave) return;
		if (saveAction === 'publish' && publishUnchanged) return;
		resetMessage();
		if (draftsEnabled && !draftsValidate && (saveAction === 'draft' || saveAction === 'autosave')) {
			fieldErrors = {};
		} else {
			const nextErrors = collectErrors(fields, draft, {
				mode: 'edit',
				root: draft,
				event: 'submit',
			});
			fieldErrors = nextErrors;
			if (Object.keys(nextErrors).length > 0) {
				error = t('validation.correctFormErrors');
				return;
			}
		}
		const body = toBody();
		const inputFingerprint = JSON.stringify(body);
		const autosaveInputFingerprint = saveAction === 'autosave' ? autosaveFingerprint(body) : '';
		if (draftsEnabled) {
			if (saveAction === 'publish') body._status = 'published';
			else if (saveAction === 'draft' || saveAction === 'autosave' || saveAction === 'unpublish') body._status = 'draft';
		}
		activeSave = true;
		const autosaveRevision = saveAction === 'autosave' ? nextAutosaveRevision() : undefined;
		if (saveAction === 'autosave') autosaveStatus = 'saving';
		try {
			const query = saveAction === 'autosave'
				? '?draft=true&autosave=true'
				: draftsEnabled && (saveAction === 'draft' || saveAction === 'publish') ? '?draft=true' : '';
			const headers: Record<string, string> = { 'Content-Type': 'application/json' };
			if (autosaveRevision !== undefined) headers[AUTOSAVE_REVISION_HEADER] = String(autosaveRevision);
			const res = await fetch(`/api/globals/${slug}${query}`, {
				method: 'POST',
				headers,
				body: JSON.stringify(body),
			});
			if (!res.ok) {
				let msg = `HTTP ${res.status}`;
				try {
					const errBody: unknown = await res.json();
					if (saveAction !== 'autosave') {
						const serverFieldErrors = validationFieldErrorsFromResponse(errBody);
						if (Object.keys(serverFieldErrors).length > 0) fieldErrors = serverFieldErrors;
					}
					if (errBody && typeof errBody === 'object') {
						const record = errBody as Record<string, unknown>;
						const first = Array.isArray(record.errors)
							? (record.errors[0] as Record<string, unknown> | undefined)
							: undefined;
						if (first && typeof first.message === 'string') msg = first.message;
						else if (typeof record.error === 'string') msg = record.error;
					}
				} catch {
					// si el body no es JSON, quedamos con el mensaje HTTP
				}
				throw new Error(msg);
			}
			const updatedDoc = (await res.json()) as Record<string, unknown>;
			const formUnchanged = JSON.stringify(toBody()) === inputFingerprint;
			doc = updatedDoc;
			if (formUnchanged) {
				if (saveAction === 'autosave') syncDraftFromServer();
				else initDraft();
			}
			lastSavedAt = typeof updatedDoc.updatedAt === 'string'
				? updatedDoc.updatedAt
				: new Date().toISOString();
			if (formUnchanged) {
				const fingerprint = autosaveFingerprint(toBody());
				lastAutosaveFingerprint = fingerprint;
				lastPersistedFingerprint = fingerprint;
			}
			await refreshVersionsCount();
			if (saveAction === 'autosave') {
				lastFailedAutosaveFingerprint = '';
				autosaveStatus = 'saved';
			}
			message = saveAction === 'autosave' ? '' : saveAction === 'draft' ? t('notifications.draftSaved') : t('notifications.saved');
			error = '';
			if (saveAction !== 'autosave') toast.success(message);
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
			if (saveAction === 'autosave') {
				lastFailedAutosaveFingerprint = autosaveInputFingerprint;
				autosaveStatus = 'error';
			}
			toast.error(error);
		} finally {
			activeSave = false;
		}
	}

	async function revertToPublished() {
		if (!revertVersionId || !confirm(t('form.revertConfirm'))) return;
		try {
			const response = await fetch(`/api/globals/${encodeURIComponent(slug)}/versions/${encodeURIComponent(revertVersionId)}`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
			});
			if (!response.ok) throw new Error(`HTTP ${response.status}`);
			toast.success(t('notifications.revertedToPublished'));
			window.location.reload();
		} catch (e) {
			const message = e instanceof Error ? e.message : String(e);
			error = message;
			toast.error(message);
		}
	}

	onMount(() => {
		let cancelled = false;
		void (async () => {
			if (!initial) await load();
			if (cancelled) return;
			lastAutosaveFingerprint = autosaveFingerprint(toBody());
			lastPersistedFingerprint = autosaveFingerprint(toBody());
			if (typeof doc.updatedAt === 'string') lastSavedAt = doc.updatedAt;
			autosaveReady = true;
		})();
		return () => { cancelled = true; autosaveReady = false; };
	});

	$effect(() => {
		const fingerprint = autosaveFingerprint(toBody());
		if (!shouldScheduleAutosave({
			enabled: draftsEnabled && autosaveOptions.enabled,
			ready: autosaveReady,
			saving: activeSave,
			fingerprint,
			lastSavedFingerprint: lastAutosaveFingerprint,
			lastFailedFingerprint: lastFailedAutosaveFingerprint,
		})) return;
		const timer = window.setTimeout(() => { void save('autosave'); }, autosaveOptions.interval);
		return () => window.clearTimeout(timer);
	});
</script>

<section class="admin-global gutter--left gutter--right">
	<Toaster position="bottom-right" richColors />
	<h1 class="admin-global-title">{label}</h1>
	<div class="admin-global-actions" aria-live="polite">
		<span>{t('form.status')} {adminDocumentStatus(draftsEnabled ? doc._status : undefined, Boolean(revertVersionId)) === 'Draft' ? t('form.statusDraft') : adminDocumentStatus(draftsEnabled ? doc._status : undefined, Boolean(revertVersionId)) === 'Changed' ? t('form.statusChanged') : t('form.statusPublished')}</span>
		{#if autosaveOptions.enabled}<span>{autosaveStatus === 'saving' ? t('form.saving') : autosaveStatus === 'error' ? t('form.saveError') : lastSavedAt ? t('form.savedAt', { time: new Date(lastSavedAt).toLocaleTimeString(translation.i18n.language) }) : t('form.pending')}</span>{/if}
		{#if versionsHref}<a href={versionsHref}>{t('form.versions', { count: currentVersionsCount })}</a>{/if}
	</div>

	<form
		novalidate
		class="admin-global-form"
		onsubmit={(e) => {
			e.preventDefault();
			save();
		}}
	>
		{#each fields as field, i (field.name || `layout-frame-${i}`)}
			{#if isFieldRenderable(field, 'edit')}
				<FieldRenderer
					field={field}
					path={field.name}
					value={draft[field.name]}
					initialValue={doc[field.name]}
					data={draft}
					sibling={draft}
					errors={fieldErrors}
					mode="edit"
					disabled={isFieldDisabled(field, 'edit')}
				onJoinRefresh={(path, value) => { draft[path] = value; }}
					{draftsEnabled}
					oninput={(path, value) => {
						draft[path] = value;
					}}
				/>
			{/if}
		{/each}
		<div class="admin-global-actions__buttons">
			{#if draftsEnabled && (!autosaveOptions.enabled || autosaveOptions.showSaveDraftButton)}<button type="button" onclick={() => save('draft')} disabled={!canUpdate || activeSave}>{t('form.saveAsDraft')}</button>{/if}
			{#if draftsEnabled && doc._status === 'published'}<button type="button" onclick={() => save('unpublish')} disabled={!canUpdate || activeSave}>{t('form.unpublish')}</button>{/if}
			{#if doc._status === 'draft' && revertVersionId}<button type="button" onclick={revertToPublished} disabled={!canUpdate || activeSave}>{t('form.revertToPublished')}</button>{/if}
			<button type="submit" disabled={!canUpdate || activeSave || publishUnchanged}>{draftsEnabled ? t('form.publish') : t('general.save')}</button>
		</div>
	</form>

	{#if error}<p class="admin-global-error">{error}</p>{/if}
	{#if message}<p class="admin-global-ok">{message}</p>{/if}
	{#if relatedDrawer}<FormDrawer request={relatedDrawer} onClose={() => (relatedDrawer = null)} />{/if}
</section>

<style>
	.admin-global {
		padding-block: var(--admin-space-4);
	}

	.admin-global-form {
		display: grid;
		gap: var(--admin-space-3);
		max-width: 40rem;
	}

	.admin-global-title {
		margin: 0 0 var(--admin-space-3);
		font-size: 1.5rem;
	}

	.admin-global-form button[type='submit'] {
		justify-self: start;
		padding: var(--admin-space-2) var(--admin-space-3);
		border: none;
		border-radius: var(--admin-radius-sm);
		background: var(--admin-accent);
		color: var(--admin-accent-fg);
		font-weight: 600;
		cursor: pointer;
	}
	.admin-global-actions, .admin-global-actions__buttons { display: flex; align-items: center; gap: .75rem; flex-wrap: wrap; }
	.admin-global-actions { margin: 0 0 var(--admin-space-3); color: var(--admin-fg-muted); font-size: .9rem; }

	.admin-global-form button[type='submit']:hover {
		filter: brightness(1.08);
	}

	.admin-global-error {
		margin-block: var(--admin-space-2);
		color: #cf222e;
	}

	.admin-global-ok {
		margin-block: var(--admin-space-2);
		color: var(--admin-accent);
	}
</style>
