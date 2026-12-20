<script lang="ts">
	import { onDestroy, setContext, untrack } from 'svelte';
	import { toast } from 'svelte-sonner';
	import { getTranslation } from '../../svelte-i18n.svelte';
	import { resolveConfiguredLabel } from '@flexicms/core/flexi/labels';
	import type { ConfiguredLabel } from '@flexicms/core/flexi/types';
	import type { FormFieldMeta, FormUploadMeta } from '@flexicms/core/admin/form-meta';
	import {
		collectErrors,
		effectiveFields,
		formatDraftValue,
		serializeDraftValue,
		validationFieldErrorsFromResponse,
		type DraftFmt,
	} from '@flexicms/core/admin/field-form';
	import { isFieldRenderable } from '@flexicms/core/admin/field-access';
	import { isSerializedFieldFunction, rehydrateFieldFunction } from '@flexicms/core/flexi/field-functions';
	import { isFullUploadCrop, type UploadCrop, type UploadEdits } from '@flexicms/core/uploads/edits';
	import FieldRenderer from './FieldRenderer.svelte';
	import UploadCropDrawer from './UploadCropDrawer.svelte';

	interface Props {
		slug: string;
		label: ConfiguredLabel;
		pluralLabel?: ConfiguredLabel;
		fields: FormFieldMeta[];
		upload: FormUploadMeta;
		initialFiles?: File[];
		onCreated: (docs: Record<string, unknown>[], action: string) => void;
	}

	let {
		slug,
		label,
		pluralLabel = undefined,
		fields,
		upload,
		initialFiles = [],
		onCreated,
	}: Props = $props();

	const translation = getTranslation();
	const { t } = translation;
	const singularLabel = $derived(resolveConfiguredLabel(label, translation.i18n.language, translation.i18n.fallbackLanguage, slug));
	const collectionTitle = $derived(
		pluralLabel
			? resolveConfiguredLabel(pluralLabel, translation.i18n.language, translation.i18n.fallbackLanguage, singularLabel)
			: singularLabel,
	);

	interface BulkItem {
		id: string;
		file: File;
		previewUrl: string | null;
	}

	interface CropState {
		itemId: string;
		fileSrc: string;
		fileName: string;
	}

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

	const fmt: DraftFmt = {
		stringify: stringifyDefault,
		resolveDefault: resolveDefaultValue,
	};

	const effectiveRoot = $derived(effectiveFields(fields));
	const validationFields = $derived(effectiveRoot.filter((field) => isFieldRenderable(field, 'create')));
	const renderFields = $derived(fields.filter((field) => isFieldRenderable(field, 'create')));
	const editAllFields = $derived(validationFields);

	function buildDraft(): Record<string, unknown> {
		const next: Record<string, unknown> = {};
		for (const field of effectiveRoot) {
			next[field.name] = formatDraftValue(field, undefined, 'create', fmt, true);
		}
		return next;
	}

	function newItemId(): string {
		if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
		return `bulk-${Date.now()}-${Math.random().toString(36).slice(2)}`;
	}

	function isImageFile(file: File): boolean {
		return file.type.startsWith('image/');
	}

	function makePreview(file: File): string | null {
		if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') return null;
		return isImageFile(file) ? URL.createObjectURL(file) : null;
	}

	function makeItem(file: File): BulkItem {
		return { id: newItemId(), file, previewUrl: upload.displayPreview ? makePreview(file) : null };
	}

	function formatFilesize(bytes: number): string {
		if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
		if (bytes < 1024) return `${Math.round(bytes)} B`;
		const units = ['kB', 'MB', 'GB', 'TB'];
		let size = bytes / 1024;
		let index = 0;
		while (size >= 1024 && index < units.length - 1) {
			size /= 1024;
			index += 1;
		}
		return `${size < 10 ? Number(size.toFixed(1)) : Math.round(size)} ${units[index]}`;
	}

	function fileExtension(name: string): string {
		const extension = name.includes('.') ? name.split('.').pop() ?? '' : '';
		return (extension || 'FILE').slice(0, 5).toUpperCase();
	}

	function initialItemSetup(files: File[]): {
		items: BulkItem[];
		drafts: Record<string, Record<string, unknown>>;
		errors: Record<string, Record<string, string>>;
		edits: Record<string, UploadEdits | null>;
	} {
		const items: BulkItem[] = [];
		const drafts: Record<string, Record<string, unknown>> = {};
		const errors: Record<string, Record<string, string>> = {};
		const edits: Record<string, UploadEdits | null> = {};
		for (const file of files) {
			const item = makeItem(file);
			items.push(item);
			drafts[item.id] = buildDraft();
			errors[item.id] = {};
			edits[item.id] = null;
		}
		return { items, drafts, errors, edits };
	}

	const initialSetup = initialItemSetup(untrack(() => initialFiles));
	let items = $state<BulkItem[]>(initialSetup.items);
	let draftsByItem = $state<Record<string, Record<string, unknown>>>(initialSetup.drafts);
	let errorsByItem = $state<Record<string, Record<string, string>>>(initialSetup.errors);
	let editsByItem = $state<Record<string, UploadEdits | null>>(initialSetup.edits);
	let activeId = $state<string | null>(initialSetup.items[0]?.id ?? null);
	let addFilesOpen = $state(false);
	let dragging = $state(false);
	let saving = $state(false);
	let cropState = $state<CropState | null>(null);
	let editAllOpen = $state(false);
	let editAllMenuOpen = $state(false);
	let editAllSelected = $state<string[]>([]);
	let editAllDraft = $state<Record<string, unknown>>({});
	let editAllErrors = $state<Record<string, string>>({});
	let fileInput: HTMLInputElement | undefined = $state();

	const activeIndex = $derived(activeId ? items.findIndex((item) => item.id === activeId) : -1);
	const activeItem = $derived(activeIndex >= 0 ? items[activeIndex] : undefined);
	const activeDraft = $derived(activeItem ? draftsByItem[activeItem.id] ?? {} : {});
	const activeErrors = $derived(activeItem ? errorsByItem[activeItem.id] ?? {} : {});
	const totalErrors = $derived(
		Object.values(errorsByItem).reduce(
			(sum, errorMap) => sum + Object.values(errorMap).filter(Boolean).length,
			0,
		),
	);
	const editAllTriggerLabel = $derived.by(() => {
		if (editAllSelected.length === 0) return t('upload.selectValue');
		return editAllFields
			.filter((field) => editAllSelected.includes(field.name))
			.map((field) => resolveConfiguredLabel(field.label, translation.i18n.language, translation.i18n.fallbackLanguage, field.name))
			.join(', ');
	});

	function activePathUpdate(path: string, value: unknown) {
		if (!activeId) return;
		const currentDraft = draftsByItem[activeId] ?? {};
		draftsByItem = {
			...draftsByItem,
			[activeId]: setDraftPath(currentDraft, path, value),
		};
	}

	setContext('flexicms:ownerCollection', () => slug);
	setContext('flexicms:updateDraftPath', activePathUpdate);

	function setDraftPath(
		root: Record<string, unknown>,
		path: string,
		value: unknown,
	): Record<string, unknown> {
		const parts = path.split('.').filter(Boolean);
		if (parts.length === 0) return root;
		const next = { ...root };
		let current: Record<string, unknown> | unknown[] = next;
		let source: Record<string, unknown> | unknown[] = root;
		for (const part of parts.slice(0, -1)) {
			const index = /^\d+$/.test(part) ? Number(part) : -1;
			const sourceValue = index >= 0
				? (Array.isArray(source) ? source[index] : undefined)
				: (!Array.isArray(source) ? source[part] : undefined);
			const child = Array.isArray(sourceValue)
				? [...sourceValue]
				: sourceValue && typeof sourceValue === 'object'
					? { ...(sourceValue as Record<string, unknown>) }
					: {};
			if (index >= 0) {
				if (!Array.isArray(current)) return next;
				current[index] = child;
			} else {
				if (Array.isArray(current)) return next;
				current[part] = child;
			}
			current = child as Record<string, unknown> | unknown[];
			source = (sourceValue && typeof sourceValue === 'object' ? sourceValue : {}) as
				| Record<string, unknown>
				| unknown[];
		}
		const last = parts[parts.length - 1];
		const lastIndex = /^\d+$/.test(last) ? Number(last) : -1;
		if (lastIndex >= 0) {
			if (Array.isArray(current)) current[lastIndex] = value;
		} else if (!Array.isArray(current)) {
			current[last] = value;
		}
		return next;
	}

	function addFiles(files: File[]) {
		if (files.length === 0) return;
		const nextItems = [...items];
		const nextDrafts = { ...draftsByItem };
		const nextErrors = { ...errorsByItem };
		const nextEdits = { ...editsByItem };
		for (const file of files) {
			const item = makeItem(file);
			nextItems.push(item);
			nextDrafts[item.id] = buildDraft();
			nextErrors[item.id] = {};
			nextEdits[item.id] = null;
		}
		items = nextItems;
		draftsByItem = nextDrafts;
		errorsByItem = nextErrors;
		editsByItem = nextEdits;
		if (!activeId) activeId = nextItems[0]?.id ?? null;
		addFilesOpen = false;
	}

	function removeItem(id: string) {
		const index = items.findIndex((item) => item.id === id);
		if (index < 0) return;
		const removed = items[index];
		if (removed.previewUrl && typeof URL !== 'undefined') URL.revokeObjectURL(removed.previewUrl);
		const nextItems = items.filter((item) => item.id !== id);
		const { [id]: _draft, ...restDrafts } = draftsByItem;
		const { [id]: _errors, ...restErrors } = errorsByItem;
		const { [id]: _edits, ...restEdits } = editsByItem;
		items = nextItems;
		draftsByItem = restDrafts;
		errorsByItem = restErrors;
		editsByItem = restEdits;
		if (activeId === id) {
			activeId = nextItems[Math.min(index, nextItems.length - 1)]?.id ?? null;
		}
	}

	function onFileInputChange(event: Event) {
		const input = event.currentTarget as HTMLInputElement;
		const files = Array.from(input.files ?? []);
		input.value = '';
		addFiles(files);
	}

	function openAddFiles() {
		if (saving) return;
		addFilesOpen = true;
	}

	function onDropzoneDragEnter(event: DragEvent) {
		event.preventDefault();
		dragging = true;
	}

	function onDropzoneDragOver(event: DragEvent) {
		event.preventDefault();
		if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
	}

	function onDropzoneDragLeave(event: DragEvent) {
		if (event.currentTarget === event.target) dragging = false;
	}

	function onDropzoneDrop(event: DragEvent) {
		event.preventDefault();
		dragging = false;
		addFiles(Array.from(event.dataTransfer?.files ?? []));
	}

	function selectItem(id: string) {
		if (saving) return;
		activeId = id;
	}

	function previousItem() {
		if (saving || activeIndex <= 0) return;
		activeId = items[activeIndex - 1]?.id ?? activeId;
	}

	function nextItem() {
		if (saving || activeIndex < 0 || activeIndex >= items.length - 1) return;
		activeId = items[activeIndex + 1]?.id ?? activeId;
	}

	function renameActive(name: string) {
		const item = activeItem;
		if (!item || saving) return;
		const renamed = new File([item.file], name, {
			type: item.file.type,
			lastModified: item.file.lastModified,
		});
		items = items.map((entry) => (entry.id === item.id ? { ...entry, file: renamed } : entry));
	}

	function errorCount(id: string): number {
		const errorMap = errorsByItem[id];
		if (!errorMap) return 0;
		return Object.values(errorMap).filter(Boolean).length;
	}

	function hasErrors(id: string): boolean {
		return errorCount(id) > 0;
	}

	function canAdjustActive(): boolean {
		const item = activeItem;
		return Boolean(
			item &&
			upload.crop !== false &&
			item.file.type.startsWith('image/') &&
			item.file.type !== 'image/svg+xml' &&
			item.file.type !== 'image/jxl' &&
			item.previewUrl,
		);
	}

	function openCrop() {
		const item = activeItem;
		if (!item?.previewUrl) return;
		cropState = { itemId: item.id, fileSrc: item.previewUrl, fileName: item.file.name };
	}

	function applyCrop(crop: UploadCrop) {
		const current = cropState;
		if (!current) return;
		const edits = isFullUploadCrop(crop) ? null : ({ crop } satisfies UploadEdits);
		editsByItem = { ...editsByItem, [current.itemId]: edits };
		cropState = null;
	}

	function errorFrom(data: unknown, status: number): string {
		if (data && typeof data === 'object') {
			const record = data as Record<string, unknown>;
			if (typeof record.error === 'string') return record.error;
			if (Array.isArray(record.errors)) {
				const first = record.errors[0] as Record<string, unknown> | undefined;
				if (typeof first?.message === 'string') return first.message;
			}
		}
		return `HTTP ${status}`;
	}

	function validateItem(item: BulkItem): Record<string, string> {
		const draft = draftsByItem[item.id] ?? {};
		return collectErrors(validationFields, draft, { mode: 'create', root: draft, event: 'submit' });
	}

	async function save() {
		if (saving || items.length === 0) return;
		const nextErrors: Record<string, Record<string, string>> = {};
		let firstErrorId: string | null = null;
		let errorTotal = 0;
		for (const item of items) {
			const itemErrors = validateItem(item);
			nextErrors[item.id] = itemErrors;
			const count = Object.values(itemErrors).filter(Boolean).length;
			if (count > 0) {
				errorTotal += count;
				firstErrorId ??= item.id;
			}
		}
		errorsByItem = nextErrors;
		if (errorTotal > 0) {
			if (firstErrorId) activeId = firstErrorId;
			toast.error(t('upload.saveFailed', { count: items.length }));
			return;
		}

		saving = true;
		const created: Record<string, unknown>[] = [];
		const failures: Array<{ id: string; message: string }> = [];
		try {
			for (const item of items) {
				const draft = draftsByItem[item.id] ?? {};
				const body: Record<string, unknown> = {};
				for (const field of validationFields) {
					body[field.name] = serializeDraftValue(field, draft[field.name]);
				}
				const crop = editsByItem[item.id]?.crop;
				const query = crop && !isFullUploadCrop(crop)
					? `?uploadEdits=${encodeURIComponent(JSON.stringify({ crop }))}`
					: '';
				const form = new FormData();
				form.set('_payload', JSON.stringify(body));
				form.set('file', item.file);
				const response = await fetch(`/api/${encodeURIComponent(slug)}${query}`, {
					method: 'POST',
					body: form,
				});
				const data: unknown = await response.json().catch(() => null);
				if (!response.ok) {
					const serverErrors = validationFieldErrorsFromResponse(data);
					if (Object.keys(serverErrors).length > 0) {
						errorsByItem = { ...errorsByItem, [item.id]: serverErrors };
					}
					const message = errorFrom(data, response.status);
					failures.push({ id: item.id, message });
					toast.error(message);
					continue;
				}
				const doc = data && typeof data === 'object'
					? (data as { doc?: Record<string, unknown> }).doc
					: undefined;
				if (doc && typeof doc === 'object' && !Array.isArray(doc)) {
					created.push(doc);
				} else {
					failures.push({ id: item.id, message: 'La API no devolvió el documento creado.' });
				}
			}
			if (failures.length > 0) {
				const firstFailed = items.find((item) => failures.some((failure) => failure.id === item.id));
				if (firstFailed) activeId = firstFailed.id;
				toast.error(t('upload.saveFailed', { count: failures.length }));
				return;
			}
			onCreated(created, 'default');
		} catch (cause) {
			toast.error(cause instanceof Error ? cause.message : t('upload.saveFailed', { count: items.length }));
		} finally {
			saving = false;
		}
	}

	function openEditAll() {
		if (saving || items.length === 0) return;
		editAllOpen = true;
		editAllMenuOpen = false;
		editAllSelected = [];
		editAllDraft = {};
		editAllErrors = {};
	}

	function toggleEditAllField(name: string, checked: boolean) {
		if (checked) {
			editAllSelected = [...editAllSelected, name];
			const field = editAllFields.find((item) => item.name === name);
			if (field) {
				editAllDraft = {
					...editAllDraft,
					[name]: formatDraftValue(field, undefined, 'create', fmt, true),
				};
			}
		} else {
			editAllSelected = editAllSelected.filter((item) => item !== name);
			const { [name]: _removed, ...rest } = editAllDraft;
			editAllDraft = rest;
		}
	}

	function updateEditAllValue(path: string, value: unknown) {
		editAllDraft = setDraftPath(editAllDraft, path, value);
	}

	function applyEditAll() {
		if (editAllSelected.length === 0) return;
		const nextDrafts = { ...draftsByItem };
		const nextErrors = { ...errorsByItem };
		for (const item of items) {
			let draft = { ...(nextDrafts[item.id] ?? {}) };
			const errors = { ...(nextErrors[item.id] ?? {}) };
			for (const name of editAllSelected) {
				draft = setDraftPath(draft, name, editAllDraft[name]);
				delete errors[name];
			}
			nextDrafts[item.id] = draft;
			nextErrors[item.id] = errors;
		}
		draftsByItem = nextDrafts;
		errorsByItem = nextErrors;
		editAllOpen = false;
		editAllMenuOpen = false;
	}

	onDestroy(() => {
		if (typeof URL === 'undefined') return;
		for (const item of items) {
			if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
		}
	});
</script>

{#snippet addFilesContent(withClose: boolean)}
	<div class="buk-add">
		<div class="buk-add-header">
			<h2>{t('upload.addFilesTitle')}</h2>
			{#if withClose}
				<button
					type="button"
					class="buk-close"
					aria-label={t('general.close')}
					title={t('general.close')}
					onclick={() => (addFilesOpen = false)}
				>
					<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true">
						<path d="M14 6L6 14M6 6L14 14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="square" />
					</svg>
				</button>
			{/if}
		</div>
		<div class="buk-add-body">
			<!-- svelte-ignore a11y_no_static_element_interactions -->
			<div
				class="buk-add-dropzone"
				class:buk-dragging={dragging}
				role="group"
				aria-label={t('upload.dropFile')}
				ondragenter={onDropzoneDragEnter}
				ondragover={onDropzoneDragOver}
				ondragleave={onDropzoneDragLeave}
				ondrop={onDropzoneDrop}
			>
				<button
					type="button"
					class="buk-pill"
					disabled={saving}
					onclick={() => fileInput?.click()}
				>
					{t('upload.selectFile')}
				</button>
				<p class="buk-drag-text">{t('upload.or')} {t('upload.dragAndDrop')}</p>
			</div>
		</div>
	</div>
{/snippet}

<div class="buk">
	<input
		bind:this={fileInput}
		class="buk-hidden-input"
		type="file"
		multiple
		accept={upload.mimeTypes?.join(', ')}
		aria-hidden="true"
		tabindex="-1"
		onchange={onFileInputChange}
	/>

	{#if items.length === 0}
		<div class="buk-add-home">
			{@render addFilesContent(false)}
		</div>
	{:else}
		<aside class="buk-sidebar" aria-label={t('upload.filesToUpload', { count: items.length })}>
			<div class="buk-sidebar-header">
				<div class="buk-sidebar-header-top">
					<div class="buk-sidebar-header-text">
						{#if totalErrors > 0}
							<div class="buk-error-pill">{t('upload.errorsCount', { count: totalErrors })}</div>
						{/if}
						<p><strong>{t('upload.filesToUpload', { count: items.length })}</strong></p>
					</div>
					<div class="buk-sidebar-header-actions">
						<button type="button" class="buk-add-button" disabled={saving} onclick={openAddFiles}>
							{t('upload.addFile')}
						</button>
					</div>
				</div>
			</div>
			<div class="buk-files" role="list">
				{#each items as item (item.id)}
					<!-- svelte-ignore a11y_no_static_element_interactions -->
					<div
						class="buk-file-row-wrap"
						class:buk-file-active={item.id === activeId}
						class:buk-file-error={hasErrors(item.id)}
						role="listitem"
					>
						<button
							type="button"
							class="buk-file-row"
							disabled={saving}
							onclick={() => selectItem(item.id)}
						>
							{#if item.previewUrl}
								<img class="buk-thumb" src={item.previewUrl} alt="" />
							{:else}
								<span class="buk-thumb buk-thumb--placeholder" aria-hidden="true">{fileExtension(item.file.name)}</span>
							{/if}
							<span class="buk-file-details">
								<span class="buk-file-name" title={item.file.name}>{item.file.name}</span>
							</span>
							<span class="buk-file-size">{formatFilesize(item.file.size)}</span>
							{#if errorCount(item.id) > 0}
								<span class="buk-error-count">{errorCount(item.id)}</span>
							{/if}
						</button>
						<button
							type="button"
							class="buk-file-remove"
							aria-label={t('form.removeFile')}
							title={t('form.removeFile')}
							disabled={saving}
							onclick={(event) => {
								event.stopPropagation();
								removeItem(item.id);
							}}
						>
							<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true">
								<path d="M14 6L6 14M6 6L14 14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="square" />
							</svg>
						</button>
					</div>
				{/each}
			</div>
		</aside>

		<div class="buk-main">
			<header class="buk-main-header">
				<h2>{collectionTitle}</h2>
			</header>
			<div class="buk-actions">
				<div class="buk-actions-nav">
					<p class="buk-location">
						<strong>{Math.max(1, activeIndex + 1)}</strong> of <strong>{items.length}</strong>
					</p>
					<div class="buk-nav-buttons">
						<button
							type="button"
							class="buk-nav-button"
							disabled={saving || activeIndex <= 0}
							aria-label={t('upload.previousFile')}
							title={t('upload.previousFile')}
							onclick={previousItem}
						>
							<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true">
								<path d="M14 8L10 12L6 8" fill="none" stroke="currentColor" stroke-width="1" stroke-linecap="square" style="transform: rotate(90deg); transform-origin: center;" />
							</svg>
						</button>
						<button
							type="button"
							class="buk-nav-button"
							disabled={saving || activeIndex >= items.length - 1}
							aria-label={t('upload.nextFile')}
							title={t('upload.nextFile')}
							onclick={nextItem}
						>
							<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true">
								<path d="M14 8L10 12L6 8" fill="none" stroke="currentColor" stroke-width="1" stroke-linecap="square" style="transform: rotate(-90deg); transform-origin: center;" />
							</svg>
						</button>
					</div>
					<button type="button" class="buk-edit-all" disabled={saving} onclick={openEditAll}>
						{t('upload.editAll')}
					</button>
				</div>
				<div class="buk-save-wrap">
					<button type="button" class="buk-save" disabled={saving} onclick={() => void save()}>
						{saving ? t('upload.uploading') : t('general.save')}
					</button>
				</div>
			</div>

			<div class="buk-content">
				{#if activeItem}
					<div class="buk-file-field">
						<div class="buk-file-preview">
							{#if activeItem.previewUrl}
								<img src={activeItem.previewUrl} alt={t('form.filePreview', { name: activeItem.file.name })} />
							{:else}
								<span class="buk-file-extension" aria-hidden="true">{fileExtension(activeItem.file.name)}</span>
							{/if}
						</div>
						<div class="buk-file-details-form">
							<input
								class="buk-filename-input"
								type="text"
								value={activeItem.file.name}
								title={activeItem.file.name}
								aria-label={t('upload.fileName')}
								disabled={saving}
								oninput={(event) => renameActive(event.currentTarget.value)}
							/>
							{#if canAdjustActive()}
								<div class="buk-upload-actions">
									<button
										type="button"
										class="buk-pill"
										disabled={saving}
										onclick={openCrop}
									>
										{t('upload.editImage')}
									</button>
								</div>
							{/if}
						</div>
						<button
							type="button"
							class="buk-file-field-remove"
							aria-label={t('form.removeFile')}
							title={t('form.removeFile')}
							disabled={saving}
							onclick={() => removeItem(activeItem.id)}
						>
							<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true">
								<path d="M14 6L6 14M6 6L14 14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="square" />
							</svg>
						</button>
					</div>

					<div class="buk-fields">
						{#each renderFields as field (field.name)}
							<FieldRenderer
								field={field}
								path={field.name}
								value={activeDraft[field.name]}
								data={activeDraft}
								sibling={activeDraft}
								errors={activeErrors}
								mode="create"
								disabled={saving}
								oninput={(fieldPath, value) => activePathUpdate(fieldPath, value)}
							/>
						{/each}
					</div>
				{/if}
			</div>
		</div>
	{/if}

	{#if addFilesOpen}
		<div class="buk-nested-layer">
			<button
				type="button"
				class="buk-nested-backdrop"
				aria-label={t('fields.closeDialog')}
				onclick={() => (addFilesOpen = false)}
			></button>
			<div class="buk-nested-panel buk-add-panel" role="dialog" aria-modal="true" aria-label={t('upload.addFilesTitle')}>
				{@render addFilesContent(true)}
			</div>
		</div>
	{/if}

	{#if editAllOpen}
		<div class="buk-nested-layer">
			<button
				type="button"
				class="buk-nested-backdrop"
				aria-label={t('fields.closeDialog')}
				onclick={() => {
					editAllOpen = false;
					editAllMenuOpen = false;
				}}
			></button>
			<div
				class="buk-nested-panel buk-edit-all-panel"
				role="dialog"
				aria-modal="true"
				aria-label={t('upload.editingMany', { count: items.length, label: collectionTitle })}
			>
				<div class="buk-edit-all-header">
					<h2>{t('upload.editingMany', { count: items.length, label: collectionTitle })}</h2>
					<button
						type="button"
						class="buk-close"
						aria-label={t('general.close')}
						title={t('general.close')}
						onclick={() => {
							editAllOpen = false;
							editAllMenuOpen = false;
						}}
					>
						<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true">
							<path d="M14 6L6 14M6 6L14 14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="square" />
						</svg>
					</button>
					<button
						type="button"
						class="buk-save buk-apply-changes"
						disabled={editAllSelected.length === 0 || saving}
						onclick={applyEditAll}
					>
						{t('general.applyChanges')}
					</button>
				</div>
				<div class="buk-edit-all-body">
					<div class="buk-edit-all-select">
						<span class="buk-edit-all-label">{t('upload.selectFields')}</span>
						<div class="buk-edit-all-select-wrap">
							<button
								type="button"
								class="buk-edit-all-trigger"
								aria-haspopup="listbox"
								aria-expanded={editAllMenuOpen}
								onclick={() => (editAllMenuOpen = !editAllMenuOpen)}
							>
								<span>{editAllTriggerLabel}</span>
								<svg viewBox="0 0 20 20" width="14" height="14" aria-hidden="true">
									<path d="M14 8L10 12L6 8" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="square" />
								</svg>
							</button>
							{#if editAllMenuOpen}
								<div class="buk-edit-all-menu" role="listbox" aria-multiselectable="true">
									{#each editAllFields as field (field.name)}
										<label class="buk-edit-all-option">
											<input
												type="checkbox"
												checked={editAllSelected.includes(field.name)}
												onchange={(event) => toggleEditAllField(field.name, event.currentTarget.checked)}
											/>
											<span>{resolveConfiguredLabel(field.label, translation.i18n.language, translation.i18n.fallbackLanguage, field.name)}</span>
										</label>
									{/each}
								</div>
							{/if}
						</div>
					</div>
					<div class="buk-edit-all-fields">
						{#each editAllSelected as fieldName (fieldName)}
							{@const editField = editAllFields.find((field) => field.name === fieldName)}
							{#if editField}
								<FieldRenderer
									field={editField}
									path={editField.name}
									value={editAllDraft[editField.name]}
									data={editAllDraft}
									sibling={editAllDraft}
									errors={editAllErrors}
									mode="create"
									disabled={saving}
									oninput={(fieldPath, value) => updateEditAllValue(fieldPath, value)}
								/>
							{/if}
						{/each}
					</div>
				</div>
			</div>
		</div>
	{/if}
</div>

{#if cropState}
	<UploadCropDrawer
		fileName={cropState.fileName}
		fileSrc={cropState.fileSrc}
		initialCrop={editsByItem[cropState.itemId]?.crop ?? null}
		onCancel={() => (cropState = null)}
		onApply={applyCrop}
	/>
{/if}

<style>
	.buk {
		display: flex;
		box-sizing: border-box;
		height: 100%;
		min-height: 0;
		overflow: hidden;
		background: var(--theme-bg);
		color: var(--theme-elevation-800);
		font-family: var(--font-body);
		font-size: 13px;
		line-height: 20px;
	}

	.buk-hidden-input {
		position: absolute;
		width: 1px;
		height: 1px;
		padding: 0;
		margin: -1px;
		overflow: hidden;
		clip: rect(0 0 0 0);
		clip-path: inset(50%);
		white-space: nowrap;
		border: 0;
	}

	.buk-add-home {
		flex: 1;
		min-width: 0;
		height: 100%;
	}

	.buk-add {
		display: flex;
		flex-direction: column;
		height: 100%;
		min-height: 0;
	}

	.buk-add-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		flex: 0 0 auto;
		height: 101px;
		padding: 0 60px;
		border-bottom: 1px solid var(--theme-border-color);
	}

	.buk-add-header h2 {
		margin: 0;
		font-size: 24px;
		font-weight: 600;
		line-height: 30px;
	}

	.buk-add-body {
		flex: 1;
		min-height: 0;
		padding: 40px 60px 60px;
	}

	.buk-add-dropzone {
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 10px;
		box-sizing: border-box;
		width: 100%;
		height: 100%;
		min-height: 300px;
		border: 1px dotted var(--theme-elevation-400);
		border-radius: 3px;
		background: var(--theme-elevation-50);
		transition: border-color 0.1s ease, background 0.1s ease;
	}

	.buk-add-dropzone.buk-dragging {
		border-color: var(--theme-success-500);
		background: var(--theme-success-150);
	}

	.buk-drag-text {
		margin: 0;
		color: var(--theme-elevation-800);
		font-size: 13px;
		line-height: 20px;
		text-transform: lowercase;
	}

	.buk-pill {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		box-sizing: border-box;
		height: 24px;
		padding: 0 8px;
		border: 1px solid transparent;
		border-radius: 3px;
		background: var(--theme-elevation-150);
		color: var(--theme-elevation-800);
		font: inherit;
		font-size: 13px;
		font-weight: 400;
		line-height: 24px;
		white-space: nowrap;
		cursor: pointer;
	}

	.buk-pill:hover:not(:disabled) {
		background: var(--theme-elevation-100);
	}

	.buk-pill:disabled {
		opacity: 0.55;
		cursor: not-allowed;
	}

	.buk-close {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 24px;
		height: 24px;
		padding: 0;
		border: 0;
		background: transparent;
		color: var(--theme-elevation-800);
		cursor: pointer;
	}

	.buk-sidebar {
		display: flex;
		flex: 0 0 300px;
		flex-direction: column;
		width: 300px;
		min-height: 0;
		border-right: 1px solid var(--theme-border-color);
		background: var(--theme-bg);
	}

	.buk-sidebar-header {
		position: sticky;
		top: 0;
		z-index: 1;
		flex: 0 0 auto;
		margin-top: 20px;
		background: var(--theme-bg);
	}

	.buk-sidebar-header-top {
		display: flex;
		align-items: flex-end;
		justify-content: space-between;
		gap: 20px;
		width: 100%;
		padding: 20px 15px;
		box-sizing: border-box;
	}

	.buk-sidebar-header-text {
		display: flex;
		flex-direction: column;
		gap: 5px;
	}

	.buk-sidebar-header-text p {
		margin: 0;
	}

	.buk-sidebar-header-actions {
		display: flex;
		align-items: center;
		gap: 20px;
	}

	.buk-add-button {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		box-sizing: border-box;
		height: 24px;
		padding: 0 8px;
		border: 0;
		border-radius: 3px;
		background: var(--theme-elevation-150);
		color: var(--theme-elevation-800);
		font: inherit;
		font-size: 13px;
		line-height: 24px;
		white-space: nowrap;
		cursor: pointer;
	}

	.buk-add-button:hover:not(:disabled) {
		background: var(--theme-elevation-100);
	}

	.buk-files {
		display: flex;
		flex: 1 1 auto;
		flex-direction: column;
		gap: 5px;
		min-height: 0;
		margin-top: 10px;
		padding: 10px 15px 5px;
		overflow-y: auto;
	}

	.buk-file-row-wrap {
		position: relative;
		flex: 0 0 auto;
	}

	.buk-file-row {
		display: flex;
		align-items: center;
		gap: 10px;
		box-sizing: border-box;
		width: 100%;
		padding: 5px;
		border: 0;
		border-radius: 4px;
		background: transparent;
		color: currentColor;
		font-family: var(--font-body);
		font-size: 13px;
		line-height: 20px;
		text-align: left;
		cursor: pointer;
	}

	.buk-file-row:hover {
		background: var(--theme-elevation-100);
	}

	.buk-file-row-wrap.buk-file-active .buk-file-row {
		background: var(--theme-elevation-100);
	}

	.buk-file-row-wrap.buk-file-error .buk-file-row {
		background: var(--theme-error-100);
	}

	.buk-file-row-wrap.buk-file-error.buk-file-active .buk-file-row,
	.buk-file-row-wrap.buk-file-error .buk-file-row:hover {
		background: var(--theme-error-200);
	}

	.buk-file-row-wrap.buk-file-active .buk-file-remove svg {
		opacity: 1;
	}

	.buk-thumb {
		display: block;
		flex: 0 0 24px;
		width: 24px;
		height: 24px;
		border-radius: 3px;
		object-fit: cover;
		background: var(--theme-elevation-150);
	}

	.buk-thumb--placeholder {
		display: grid;
		place-items: center;
		color: var(--theme-elevation-450);
		font-size: 8px;
		font-weight: 700;
		letter-spacing: 0.02em;
	}

	.buk-file-details {
		display: flex;
		flex: 1 1 auto;
		flex-direction: column;
		min-width: 0;
	}

	.buk-file-name {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.buk-file-size {
		flex-shrink: 0;
		padding-right: 18px;
		color: var(--theme-elevation-450);
		font-size: 10px;
		line-height: 20px;
	}

	.buk-file-remove {
		position: absolute;
		top: 50%;
		right: 5px;
		display: flex;
		align-items: center;
		justify-content: center;
		width: 20px;
		height: 20px;
		padding: 0;
		border: 0;
		border-radius: 4px;
		background: transparent;
		color: currentColor;
		transform: translateY(-50%);
		cursor: pointer;
	}

	.buk-file-remove svg {
		width: 20px;
		height: 20px;
		opacity: 0.75;
	}

	.buk-file-remove:hover {
		background: var(--theme-elevation-200);
	}

	.buk-file-row-wrap.buk-file-error .buk-file-remove:hover {
		background: var(--theme-error-50);
	}

	.buk-file-row-wrap.buk-file-error .buk-file-remove:hover svg {
		opacity: 1;
	}

	.buk-error-pill {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		align-self: flex-start;
		box-sizing: border-box;
		height: 18px;
		padding: 0 5px;
		border-radius: 8px;
		background: var(--theme-error-300);
		color: var(--theme-error-950);
		font-size: 11px;
		font-weight: 500;
		line-height: 18px;
	}

	.buk-error-count {
		position: absolute;
		top: 0;
		right: 0;
		display: flex;
		align-items: center;
		justify-content: center;
		width: 18px;
		height: 18px;
		padding: 0 5px;
		box-sizing: border-box;
		border-radius: 50%;
		background: var(--theme-error-300);
		color: var(--theme-error-950);
		font-size: 11px;
		font-weight: 500;
		line-height: 18px;
		transform: translate(50%, -50%);
	}

	.buk-main {
		display: flex;
		flex: 1 1 auto;
		flex-direction: column;
		min-width: 0;
		min-height: 0;
	}

	.buk-main-header {
		display: flex;
		align-items: center;
		flex: 0 0 auto;
		height: 101px;
		padding: 0 60px;
		border-bottom: 1px solid var(--theme-border-color);
	}

	.buk-main-header h2 {
		margin: 0;
		font-size: 24px;
		font-weight: 600;
		line-height: 30px;
	}

	.buk-actions {
		display: flex;
		align-items: center;
		flex: 0 0 auto;
		height: 56px;
		padding: 0 60px;
		border-bottom: 1px solid var(--theme-border-color);
		background: var(--theme-bg);
	}

	.buk-actions-nav {
		display: flex;
		flex: 1 1 auto;
		align-items: center;
		gap: 20px;
		min-width: 0;
	}

	.buk-location {
		margin: 0;
		font-variant-numeric: tabular-nums;
		white-space: nowrap;
	}

	.buk-nav-buttons {
		display: flex;
		align-items: center;
		gap: 10px;
	}

	.buk-nav-button {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 24px;
		height: 24px;
		padding: 0;
		border: 1px solid transparent;
		border-radius: 3px;
		background: var(--theme-elevation-100);
		color: var(--theme-elevation-800);
		cursor: pointer;
	}

	.buk-nav-button:hover:not(:disabled) {
		background: var(--theme-elevation-200);
	}

	.buk-nav-button:disabled {
		opacity: 0.4;
		cursor: not-allowed;
	}

	.buk-edit-all {
		display: inline-flex;
		align-items: center;
		box-sizing: border-box;
		height: 24px;
		padding: 0 8px;
		border: 0;
		border-radius: 3px;
		background: var(--theme-elevation-150);
		color: var(--theme-elevation-800);
		font-family: var(--font-body);
		font-size: 13px;
		line-height: 24px;
		white-space: nowrap;
		cursor: pointer;
	}

	.buk-edit-all:hover:not(:disabled) {
		background: var(--theme-elevation-100);
	}

	.buk-edit-all:disabled {
		opacity: 0.55;
		cursor: not-allowed;
	}

	.buk-save-wrap {
		display: flex;
		flex: 0 0 auto;
		align-items: center;
		gap: 20px;
		margin-left: auto;
		white-space: nowrap;
	}

	.buk-save {
		box-sizing: border-box;
		height: 32px;
		padding: 4px 12px;
		border: 1px solid transparent;
		border-radius: 3px;
		background: var(--theme-elevation-800);
		color: var(--theme-elevation-0);
		font-family: var(--font-body);
		font-size: 13px;
		font-weight: 400;
		line-height: 22px;
		cursor: pointer;
	}

	.buk-save:hover:not(:disabled) {
		background: var(--theme-elevation-1000);
	}

	.buk-save:disabled {
		opacity: 0.55;
		cursor: not-allowed;
	}

	.buk-content {
		flex: 1 1 auto;
		min-height: 0;
		padding: 30px 60px 40px;
		overflow-y: auto;
	}

	.buk-file-field {
		position: relative;
		display: flex;
		align-items: stretch;
		min-height: 131px;
		margin-bottom: 20px;
		border-radius: 3px;
		background: var(--theme-elevation-50);
	}

	.buk-file-preview {
		position: relative;
		display: flex;
		align-items: center;
		justify-content: center;
		flex: 0 0 150px;
		width: 150px;
		overflow: hidden;
		border-radius: 3px 0 0 3px;
		background: var(--theme-elevation-100);
	}

	.buk-file-preview img {
		position: absolute;
		inset: 0;
		display: block;
		width: 100%;
		height: 100%;
		object-fit: contain;
	}

	.buk-file-extension {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		color: var(--theme-elevation-450);
		font-size: 12px;
		font-weight: 700;
	}

	.buk-file-details-form {
		display: flex;
		flex: 1 1 auto;
		flex-direction: column;
		gap: 10px;
		min-width: 0;
		padding: 20px 60px 20px 20px;
	}

	.buk-filename-input {
		box-sizing: border-box;
		width: 100%;
		height: 40px;
		padding: 8px 15px;
		border: 1px solid var(--theme-elevation-150);
		border-radius: 3px;
		background: var(--theme-bg);
		color: var(--theme-elevation-800);
		font-family: var(--font-body);
		font-size: 13px;
		line-height: 20px;
		appearance: none;
		box-shadow: 0 2px 2px -1px rgb(0 0 0 / 10%);
		transition: border-color 0.1s ease, box-shadow 0.1s ease;
	}

	.buk-filename-input:hover:not(:disabled) {
		border-color: var(--theme-elevation-250);
	}

	.buk-filename-input:focus {
		border-color: var(--theme-elevation-400);
		outline: none;
	}

	.buk-upload-actions {
		display: flex;
		flex-wrap: wrap;
		gap: 10px;
		margin-top: 10px;
	}

	.buk-file-field-remove {
		position: absolute;
		top: 20px;
		right: 20px;
		display: flex;
		align-items: center;
		justify-content: center;
		width: 24px;
		height: 24px;
		padding: 0;
		border: 1px solid var(--theme-elevation-150);
		border-radius: 50%;
		background: transparent;
		color: var(--theme-elevation-800);
		cursor: pointer;
	}

	.buk-file-field-remove:hover {
		background: var(--theme-elevation-150);
	}

	.buk-fields {
		display: grid;
		gap: 0;
	}

	.buk-nested-layer {
		position: fixed;
		z-index: 1300;
		inset: 0;
		display: flex;
		justify-content: flex-end;
	}

	.buk-nested-backdrop {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		padding: 0;
		border: 0;
		background: rgb(0 0 0 / 12%);
		cursor: default;
	}

	.buk-nested-panel {
		position: relative;
		z-index: 1;
		width: min(100% - 3.75rem, 120rem);
		height: 100%;
		overflow: auto;
		background: var(--admin-bg);
		color: var(--admin-fg);
		box-shadow: -0.5rem 0 2rem rgb(0 0 0 / 16%);
	}

	.buk-add-panel {
		overflow: hidden;
	}

	.buk-edit-all-header {
		display: flex;
		align-items: center;
		gap: 20px;
		padding: 50px 60px 20px;
	}

	.buk-edit-all-header h2 {
		flex: 1 1 auto;
		margin: 0;
		font-size: 24px;
		font-weight: 600;
		line-height: 30px;
	}

	.buk-apply-changes {
		height: 32px;
	}

	.buk-edit-all-body {
		display: grid;
		gap: 20px;
		padding: 0 60px 40px;
	}

	.buk-edit-all-select {
		display: grid;
		gap: 5px;
	}

	.buk-edit-all-label {
		font-size: 13px;
		line-height: 20px;
	}

	.buk-edit-all-select-wrap {
		position: relative;
	}

	.buk-edit-all-trigger {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 10px;
		box-sizing: border-box;
		width: 100%;
		min-height: 40px;
		padding: 8px 10px;
		border: 1px solid var(--theme-elevation-150);
		border-radius: 3px;
		background: var(--theme-bg);
		color: var(--theme-elevation-800);
		font-family: var(--font-body);
		font-size: 13px;
		text-align: left;
		cursor: pointer;
	}

	.buk-edit-all-trigger:focus {
		border-color: var(--theme-elevation-400);
		outline: none;
	}

	.buk-edit-all-menu {
		position: absolute;
		z-index: 2;
		top: calc(100% + 4px);
		left: 0;
		right: 0;
		display: flex;
		flex-direction: column;
		padding: 4px;
		border: 1px solid var(--admin-border);
		border-radius: 6px;
		background: var(--admin-bg);
		box-shadow: 0 8px 24px rgb(0 0 0 / 12%);
	}

	.buk-edit-all-option {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 6px 10px;
		border-radius: var(--admin-radius-sm);
		color: var(--admin-fg-muted);
		font-size: 13px;
		cursor: pointer;
	}

	.buk-edit-all-option:hover {
		background: var(--theme-elevation-100);
		color: var(--admin-fg);
	}

	.buk-edit-all-fields {
		display: grid;
	}

	.buk-pill:focus-visible,
	.buk-add-button:focus-visible,
	.buk-close:focus-visible,
	.buk-file-row:focus-visible,
	.buk-file-remove:focus-visible,
	.buk-nav-button:focus-visible,
	.buk-edit-all:focus-visible,
	.buk-save:focus-visible,
	.buk-filename-input:focus-visible,
	.buk-file-field-remove:focus-visible,
	.buk-edit-all-trigger:focus-visible {
		outline: 2px solid var(--theme-elevation-400);
		outline-offset: 2px;
	}

	@media (max-width: 720px) {
		.buk {
			flex-direction: column-reverse;
		}

		.buk-sidebar {
			flex: 0 0 auto;
			width: 100%;
			max-height: 40%;
			border-right: 0;
			border-top: 1px solid var(--theme-border-color);
		}

		.buk-main-header,
		.buk-add-header {
			height: 72px;
			padding: 0 20px;
		}

		.buk-actions {
			height: auto;
			min-height: 56px;
			padding: 8px 20px;
			flex-wrap: wrap;
			gap: 10px;
		}

		.buk-content,
		.buk-add-body {
			padding-left: 20px;
			padding-right: 20px;
		}

		.buk-file-field {
			flex-wrap: wrap;
		}

		.buk-file-preview {
			flex-basis: 100px;
			width: 100px;
		}

		.buk-nested-panel {
			width: 100%;
		}
	}
</style>
