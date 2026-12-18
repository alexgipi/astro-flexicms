<script lang="ts">
	import type { FormFieldMeta } from '@flexicms/core/admin/form-meta';
	import { moveSortableItem, sortableIndexes, sortableList, type SortableEvent } from '@flexicms/core/admin/sortable';
	import UploadRequiredField from './UploadRequiredField.svelte';
	import { serializeRequiredCreateFields, requiredFieldBlockReason } from '@flexicms/core/admin/upload-required-fields';
	import { getTranslation } from '../../svelte-i18n.svelte';
	import { formatFieldLabel, resolveConfiguredLabel } from '@flexicms/core/flexi/labels';
	import type { CollectionLabels, ConfiguredLabel } from '@flexicms/core/flexi/types';
	const translation = getTranslation();
	const { t } = translation;

	interface Target {
		slug: string;
		label?: ConfiguredLabel;
		labels?: CollectionLabels;
		canCreate: boolean;
		displayPreview: boolean;
		adminThumbnail?: string;
		mimeTypes?: string[];
	}

	interface UploadRef {
		relationTo: string;
		id: string;
	}

	interface OptionsResponse {
		targets: Target[];
		docs: Record<string, unknown>[];
		selectedDocs: Array<{ relationTo: string; doc: Record<string, unknown> }>;
		invalidSelected?: string[];
		createFields?: FormFieldMeta[];
	}

	interface Props {
		field: FormFieldMeta;
		path: string;
		value: unknown;
		initialValue?: unknown;
		data: Record<string, unknown>;
		sibling: Record<string, unknown>;
		mode: 'create' | 'edit';
		id?: unknown;
		disabled: boolean;
		ownerCollection: string;
		oninput: (path: string, value: unknown) => void;
	}

	let {
		field,
		path,
		value,
		initialValue = undefined,
		data,
		sibling,
		mode,
		id = undefined,
		disabled,
		ownerCollection,
		oninput,
	}: Props = $props();

	function targetLabel(target: Target | undefined): string {
		return resolveConfiguredLabel(target?.labels?.singular ?? target?.label, translation.i18n.language, translation.i18n.fallbackLanguage, target?.slug ?? '');
	}

	let targets = $state<Target[]>([]);
	let docs = $state<Record<string, unknown>[]>([]);
	let hydratedDocs = $state<Record<string, Record<string, unknown>>>({});
	let search = $state('');
	let modalOpen = $state(false);
	let modalMode = $state<'existing' | 'upload'>('existing');
	let loading = $state(false);
	let uploading = $state(false);
	let dragging = $state(false);
	let error = $state('');
	let selectedFile = $state<File | null>(null);
	let selectedFilePreview = $state<string | undefined>();
	let fileInput = $state<HTMLInputElement>();
	let createFields = $state<FormFieldMeta[]>([]);
	let createFieldsReady = $state(false);
	let createData = $state<Record<string, unknown>>({});

	const polymorphic = $derived(Array.isArray(field.relationTo));
	const hasMany = $derived(field.hasMany === true);
	const minRows = $derived(field.minRows ?? 0);
	const maxRows = $derived(field.maxRows);
	const sortable = $derived(field.isSortable !== false);
	const declaredTargets = $derived(
		Array.isArray(field.relationTo)
			? field.relationTo.filter((target): target is string => typeof target === 'string')
			: typeof field.relationTo === 'string'
				? [field.relationTo]
				: [],
	);
	let activeTargetOverride = $state('');
	const activeTarget = $derived(activeTargetOverride || declaredTargets[0] || '');
	const activeTargetMeta = $derived(targets.find((target) => target.slug === activeTarget));
	const canCreate = $derived(activeTargetMeta?.canCreate === true);
	const blockedCreateFields = $derived(createFields.filter((targetField) => requiredFieldBlockReason(targetField)));
	const createBlocked = $derived(blockedCreateFields.length > 0);
	const accept = $derived(activeTargetMeta?.mimeTypes?.join(',') ?? undefined);
	const visibleFilePreview = $derived(activeTargetMeta?.displayPreview === false ? undefined : selectedFilePreview);

	function idFrom(raw: unknown): string | undefined {
		if (raw === null || raw === undefined || raw === '') return undefined;
		if (typeof raw === 'object' && !Array.isArray(raw)) {
			const nestedId = (raw as Record<string, unknown>).id;
			return nestedId === null || nestedId === undefined || nestedId === '' ? undefined : String(nestedId);
		}
		return typeof raw === 'string' || typeof raw === 'number' ? String(raw) : undefined;
	}

	function parseRef(raw: unknown): UploadRef | undefined {
		if (polymorphic) {
			if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
			const ref = raw as Record<string, unknown>;
			const relationTo = ref.relationTo;
			const refId = idFrom(ref.value);
			return typeof relationTo === 'string' && refId ? { relationTo, id: refId } : undefined;
		}
		const refId = idFrom(raw);
		const relationTo = declaredTargets[0];
		return relationTo && refId ? { relationTo, id: refId } : undefined;
	}

	const selected = $derived.by(() => {
		const values = hasMany ? (Array.isArray(value) ? value : []) : value === null || value === undefined || value === '' ? [] : [value];
		const refs = values.map(parseRef).filter((ref): ref is UploadRef => Boolean(ref));
		return refs.filter((ref, index) => refs.findIndex((item) => item.relationTo === ref.relationTo && item.id === ref.id) === index);
	});
	const atMaxRows = $derived(hasMany && maxRows !== undefined && selected.length >= maxRows);

	function refKey(ref: UploadRef): string {
		return `${ref.relationTo}:${ref.id}`;
	}

	function docId(doc: Record<string, unknown>): string | undefined {
		return idFrom(doc.id);
	}

	function emitRefs(refs: UploadRef[]) {
		if (hasMany) {
			oninput(path, refs.map((ref) => polymorphic ? { relationTo: ref.relationTo, value: ref.id } : ref.id));
			return;
		}
		const ref = refs[0];
		oninput(path, ref ? (polymorphic ? { relationTo: ref.relationTo, value: ref.id } : ref.id) : null);
	}

	function isSelected(ref: UploadRef): boolean {
		return selected.some((item) => item.relationTo === ref.relationTo && item.id === ref.id);
	}

	function selectDoc(doc: Record<string, unknown>, relationTo = activeTarget) {
		const selectedId = docId(doc);
		if (!relationTo || !selectedId) return;
		const ref = { relationTo, id: selectedId };
		if (isSelected(ref)) return;
		emitRefs(hasMany ? [...selected, ref] : [ref]);
		if (!hasMany) closeModal();
	}

	function remove(index: number) {
		if (selected.length <= minRows) return;
		emitRefs(selected.filter((_, itemIndex) => itemIndex !== index));
	}

	function move(index: number, direction: -1 | 1) {
		const nextIndex = index + direction;
		if (nextIndex < 0 || nextIndex >= selected.length) return;
		const next = [...selected];
		const [item] = next.splice(index, 1);
		next.splice(nextIndex, 0, item);
		emitRefs(next);
	}

	function onSortEnd(event: SortableEvent) {
		const { oldIndex, newIndex } = sortableIndexes(event);
		if (oldIndex === undefined || newIndex === undefined || oldIndex === newIndex) return;
		emitRefs(moveSortableItem(selected, oldIndex, newIndex));
	}

	function displayName(doc: Record<string, unknown> | undefined, fallbackId: string): string {
		if (doc) {
			for (const key of ['filename', 'title', 'name', 'alt']) {
				const candidate = doc[key];
				if (typeof candidate === 'string' && candidate.trim()) return candidate;
			}
		}
		return fallbackId;
	}

	function protectedFileUrl(doc: Record<string, unknown>, targetSlug: string, sizeName?: string): string | undefined {
		const docIdValue = docId(doc);
		if (!docIdValue) return undefined;
		const originalFilename = typeof doc.filename === 'string' && doc.filename ? doc.filename : 'download';
		let filename = originalFilename;
		if (sizeName) {
			const extensionIndex = originalFilename.lastIndexOf('.');
			const hasExtension = extensionIndex > 0;
			const extension = hasExtension ? originalFilename.slice(extensionIndex) : '';
			const base = hasExtension ? originalFilename.slice(0, extensionIndex) : originalFilename;
			const suffix = sizeName.normalize('NFKC').replace(/[^\p{L}\p{N}_-]/gu, '-').replace(/-+/g, '-').replace(/^[-_]+|[-_]+$/g, '') || 'size';
			filename = `${base}-${suffix}${extension}`;
		}
		const path = `/api/${encodeURIComponent(targetSlug)}/${encodeURIComponent(docIdValue)}/file/${encodeURIComponent(filename)}`;
		return sizeName ? `${path}?size=${encodeURIComponent(sizeName)}` : path;
	}

	function previewUrl(doc: Record<string, unknown> | undefined, targetSlug: string): string | undefined {
		if (!doc || (targets.find((item) => item.slug === targetSlug)?.displayPreview ?? field.displayPreview !== false) === false) return undefined;
		if (typeof doc.thumbnailURL === 'string' && doc.thumbnailURL) return doc.thumbnailURL;
		const target = targets.find((item) => item.slug === targetSlug);
		if (target?.adminThumbnail && doc.sizes && typeof doc.sizes === 'object' && !Array.isArray(doc.sizes)) {
			const size = (doc.sizes as Record<string, unknown>)[target.adminThumbnail];
			if (size && typeof size === 'object') {
				const url = (size as Record<string, unknown>).url;
				if (typeof url === 'string' && url) return url;
				const protectedUrl = protectedFileUrl(doc, targetSlug, target.adminThumbnail);
				if (protectedUrl) return protectedUrl;
			}
		}
		if (typeof doc.url === 'string' && doc.url) return doc.url;
		return protectedFileUrl(doc, targetSlug);
	}

	function populatedDoc(ref: UploadRef): Record<string, unknown> | undefined {
		const rawValue = initialValue === undefined ? value : initialValue;
		const values = hasMany ? (Array.isArray(rawValue) ? rawValue : []) : rawValue === null || rawValue === undefined || rawValue === '' ? [] : [rawValue];
		for (const raw of values) {
			const rawRef = parseRef(raw);
			if (!rawRef || rawRef.relationTo !== ref.relationTo || rawRef.id !== ref.id) continue;
			const candidate = polymorphic && raw && typeof raw === 'object' && !Array.isArray(raw)
				? (raw as Record<string, unknown>).value
				: raw;
			if (candidate && typeof candidate === 'object' && !Array.isArray(candidate) && docId(candidate as Record<string, unknown>) === ref.id) {
				return candidate as Record<string, unknown>;
			}
		}
		return undefined;
	}

	function selectedDoc(ref: UploadRef): Record<string, unknown> | undefined {
		return populatedDoc(ref)
			?? hydratedDocs[refKey(ref)]
			?? docs.find((doc) => docId(doc) === ref.id && ref.relationTo === activeTarget);
	}

	function openModal(view: 'existing' | 'upload') {
		if (disabled || atMaxRows) return;
		modalMode = view;
		modalOpen = true;
		error = '';
		search = '';
		selectedFile = null;
		createData = {};
		createFields = [];
		createFieldsReady = false;
		if (fileInput) fileInput.value = '';
	}

	function closeModal(force = false) {
		if (uploading && !force) return;
		modalOpen = false;
		dragging = false;
		selectedFile = null;
		createData = {};
		createFields = [];
		createFieldsReady = false;
		if (fileInput) fileInput.value = '';
	}

	function getCreateData(path: string): unknown {
		return path.split('.').filter(Boolean).reduce<unknown>((current, part) => {
			if (!current || typeof current !== 'object' || Array.isArray(current)) return undefined;
			return (current as Record<string, unknown>)[part];
		}, createData);
	}

	function hasMissingRequiredCreateField(): boolean {
		return createFields.some((targetField) => {
			const value = getCreateData(targetField.name);
			if (targetField.type === 'checkbox') return value === undefined || value === null;
			if (value === undefined || value === null) return true;
			if (typeof value === 'string') return value.trim() === '';
			if (Array.isArray(value)) return value.length === 0;
			return false;
		});
	}

	function setCreateData(path: string, value: unknown) {
		const parts = path.split('.').filter(Boolean);
		if (parts.length === 0) return;
		const next = { ...createData };
		let current = next;
		let source: Record<string, unknown> = createData;
		for (const part of parts.slice(0, -1)) {
			const existing = source[part];
			const child = existing && typeof existing === 'object' && !Array.isArray(existing)
				? { ...(existing as Record<string, unknown>) }
				: {};
			current[part] = child;
			current = child;
			source = existing && typeof existing === 'object' && !Array.isArray(existing)
				? existing as Record<string, unknown>
				: {};
		}
		current[parts[parts.length - 1]] = value;
		createData = next;
	}

	$effect(() => {
		const file = selectedFile;
		if (!file?.type.startsWith('image/')) {
			selectedFilePreview = undefined;
			return;
		}
		const objectUrl = URL.createObjectURL(file);
		selectedFilePreview = objectUrl;
		return () => URL.revokeObjectURL(objectUrl);
	});

	function acceptFiles(files: FileList | File[]) {
		selectedFile = files[0] ?? null;
		if (fileInput) fileInput.value = '';
		if (files.length > 1) error = 'Sube un archivo cada vez.';
		else error = '';
	}

	function onDrop(event: DragEvent) {
		event.preventDefault();
		dragging = false;
		if (event.dataTransfer?.files) acceptFiles(event.dataTransfer.files);
	}

	function formatBytes(value: number): string {
		if (value < 1024) return `${value} B`;
		const units = ['KB', 'MB', 'GB'];
		let size = value / 1024;
		let unit = units[0];
		for (let index = 1; size >= 1024 && index < units.length; index++) {
			size /= 1024;
			unit = units[index];
		}
		return `${size < 10 ? size.toFixed(1) : Math.round(size)} ${unit}`;
	}

	function errorFrom(data: unknown, status: number): string {
		if (data && typeof data === 'object') {
			const response = data as Record<string, unknown>;
			if (typeof response.error === 'string') return response.error;
			if (Array.isArray(response.errors)) {
				const first = response.errors[0] as Record<string, unknown> | undefined;
				if (typeof first?.message === 'string') return first.message;
			}
		}
		return `No se pudo subir el archivo (HTTP ${status}).`;
	}

	async function addUploadedDoc(collection: string, doc: Record<string, unknown>): Promise<boolean> {
		const target = targets.find((item) => item.slug === collection && item.canCreate);
		const uploadedId = docId(doc);
		if (!target || !uploadedId || atMaxRows) return false;
		const ref = { relationTo: collection, id: uploadedId };
		try {
			const response = await fetch('/api/admin/upload-field/options', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					ownerCollection,
					fieldPath: path,
					data,
					siblingData: sibling,
					operation: mode === 'create' ? 'create' : 'update',
					id,
					relationTo: collection,
					validateSelected: true,
					selected: [{ relationTo: collection, id: uploadedId }],
				}),
			});
			if (!response.ok) throw new Error(`No se pudo validar el archivo subido (${response.status}).`);
			const result = (await response.json()) as OptionsResponse;
			const allowed = result.selectedDocs?.find((item) => item.relationTo === collection && docId(item.doc) === uploadedId);
			if (!allowed) {
				error = result.invalidSelected?.includes(refKey(ref))
					? 'El archivo no cumple filterOptions y no se añadió al campo.'
					: 'No se pudo leer el archivo subido; no se añadió al campo.';
				return false;
			}
			if (!isSelected(ref)) emitRefs(hasMany ? [...selected, ref] : [ref]);
			hydratedDocs = { ...hydratedDocs, [refKey(ref)]: allowed.doc };
			if (collection === activeTarget) docs = [allowed.doc, ...docs.filter((item) => docId(item) !== uploadedId)];
			return true;
		} catch (cause) {
			error = cause instanceof Error ? cause.message : 'No se pudo validar el archivo subido.';
			return false;
		}
	}

	async function uploadNewFile() {
		if (disabled || !activeTargetMeta?.canCreate || !selectedFile || uploading || loading || !createFieldsReady || atMaxRows) return;
		if (blockedCreateFields.length > 0) {
			error = `No se puede subir desde aquí: ${blockedCreateFields.map((targetField) => requiredFieldBlockReason(targetField)).join(' ')}`;
			return;
		}
		if (hasMissingRequiredCreateField()) {
			error = 'Completa todos los campos requeridos antes de subir el archivo.';
			return;
		}
		const serialized = serializeRequiredCreateFields(createFields, createData);
		if (!serialized.data) {
			error = serialized.errors.join(' ');
			return;
		}
		error = '';
		uploading = true;
		try {
			const formData = new FormData();
			formData.set('_payload', JSON.stringify(serialized.data));
			formData.set('file', selectedFile);
			const response = await fetch(`/api/${encodeURIComponent(activeTarget)}`, {
				method: 'POST',
				body: formData,
			});
			const responseBody = await response.json().catch(() => null);
			if (!response.ok) throw new Error(errorFrom(responseBody, response.status));
			const doc = responseBody && typeof responseBody === 'object'
				? (responseBody as Record<string, unknown>).doc
				: undefined;
			if (!doc || typeof doc !== 'object' || Array.isArray(doc)) throw new Error('La API no devolvió el documento creado.');
			if (await addUploadedDoc(activeTarget, doc as Record<string, unknown>)) closeModal(true);
		} catch (cause) {
			error = cause instanceof Error ? cause.message : 'No se pudo subir el archivo.';
		} finally {
			uploading = false;
		}
	}


	$effect(() => {
		const controller = new AbortController();
		const selectedRefs = selected
			.filter((ref) => !populatedDoc(ref))
			.map((ref) => ({ relationTo: ref.relationTo, id: ref.id }));
		const shouldLoadOptions = modalOpen && modalMode === 'existing';
		const shouldLoadCreateFields = modalOpen && modalMode === 'upload';
		const requestPath = path;
		const requestOwner = ownerCollection;
		const requestData = data;
		const requestSibling = sibling;
		const requestMode = mode;
		const requestId = id;
		const relationTo = activeTarget || undefined;
		const requestSearch = search;
		if (shouldLoadCreateFields) createFieldsReady = false;
		loading = true;

		fetch('/api/admin/upload-field/options', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			signal: controller.signal,
			body: JSON.stringify({
				ownerCollection: requestOwner,
				fieldPath: requestPath,
				data: requestData,
				siblingData: requestSibling,
				operation: requestMode === 'create' ? 'create' : 'update',
				id: requestId,
				...(relationTo && (shouldLoadOptions || shouldLoadCreateFields) ? { relationTo } : {}),
				...(shouldLoadOptions && requestSearch ? { search: requestSearch } : {}),
				...(shouldLoadCreateFields ? { includeCreateFields: true } : {}),
				selected: selectedRefs,
			}),
		})
			.then(async (response) => {
				if (!response.ok) throw new Error(`No se pudieron cargar las opciones (${response.status}).`);
				return (await response.json()) as OptionsResponse;
			})
			.then((result) => {
				if (controller.signal.aborted) return;
				const availableTargets = Array.isArray(result.targets) ? result.targets : [];
				targets = availableTargets;
				if (availableTargets.length > 0 && !availableTargets.some((target) => target.slug === activeTarget)) {
					activeTargetOverride = availableTargets[0].slug;
				}
				docs = shouldLoadOptions && Array.isArray(result.docs) ? result.docs : [];
				createFields = shouldLoadCreateFields && Array.isArray(result.createFields) ? result.createFields : [];
				if (shouldLoadCreateFields) {
					createFieldsReady = Array.isArray(result.createFields);
					createData = {};
					for (const targetField of createFields) {
						if (targetField.type === 'checkbox') setCreateData(targetField.name, false);
					}
				}
				const nextHydrated: Record<string, Record<string, unknown>> = {};
				for (const item of Array.isArray(result.selectedDocs) ? result.selectedDocs : []) {
					const selectedId = docId(item.doc);
					if (typeof item.relationTo === 'string' && selectedId) {
						nextHydrated[refKey({ relationTo: item.relationTo, id: selectedId })] = item.doc;
					}
				}
				hydratedDocs = nextHydrated;
			})
			.catch((cause: unknown) => {
				if (cause instanceof DOMException && cause.name === 'AbortError') return;
				error = cause instanceof Error ? cause.message : 'No se pudieron cargar las opciones.';
			})
			.finally(() => {
				if (!controller.signal.aborted) loading = false;
			});

		return () => controller.abort();
	});

	$effect(() => {
		if (typeof window === 'undefined' || !modalOpen) return;
		const handleKeydown = (event: KeyboardEvent) => {
			if (event.key === 'Escape') closeModal();
		};
		window.addEventListener('keydown', handleKeydown);
		return () => window.removeEventListener('keydown', handleKeydown);
	});
</script>

<div class="urf" class:urf-disabled={disabled}>
	{#if selected.length > 0}
		<ul
			class="urf-selected"
			aria-label={t('fields.selectedFiles')}
			use:sortableList={{
				disabled: disabled || !hasMany || !sortable,
				handle: '.urf-drag-handle',
				onEnd: onSortEnd,
			}}
		>
			{#each selected as ref, index (`${ref.relationTo}:${ref.id}`)}
				{@const doc = selectedDoc(ref)}
				{@const preview = previewUrl(doc, ref.relationTo)}
				<li class="urf-selected-item">
					{#if hasMany && sortable}
						<button type="button" class="urf-drag-handle" disabled={disabled} aria-label={t('fields.dragRow')} title={t('fields.dragToReorder')}>⠿</button>
					{/if}
					{#if preview}
						<img class="urf-preview" src={preview} alt="" loading="lazy" />
					{:else}
						<span class="urf-file-icon" aria-hidden="true">FILE</span>
					{/if}
					<span class="urf-selected-name">
						<strong>{displayName(doc, ref.id)}</strong>
						{#if polymorphic}<small>{targetLabel(targets.find((target) => target.slug === ref.relationTo)) || ref.relationTo}</small>{/if}
					</span>
					<span class="urf-actions">
						{#if hasMany && sortable}
						<button type="button" class="urf-icon-button" aria-label={t('fields.moveUp')} disabled={disabled || index === 0} onclick={() => move(index, -1)}>↑</button>
							<button type="button" class="urf-icon-button" aria-label={t('fields.moveDown')} disabled={disabled || index === selected.length - 1} onclick={() => move(index, 1)}>↓</button>
						{/if}
						<button type="button" class="urf-icon-button urf-remove" aria-label={t('form.removeFile')} disabled={disabled || selected.length <= minRows} onclick={() => remove(index)}>{t('form.removeFile')}</button>
					</span>
				</li>
			{/each}
		</ul>
	{/if}

	<div class="urf-actions-row">
		<button type="button" class="urf-button" disabled={disabled || !activeTargetMeta || atMaxRows} onclick={() => openModal('existing')}>
			{t('upload.selectExisting')}
		</button>
		{#if canCreate}
			<button type="button" class="urf-button urf-primary" disabled={disabled || atMaxRows} onclick={() => openModal('upload')}>
				{t('upload.uploadNew')}
			</button>
		{/if}
		{#if hasMany}<span class="urf-count">{t('upload.selectedCount', { count: selected.length })}{maxRows !== undefined ? ` / ${maxRows}` : ''}</span>{/if}
	</div>
	{#if hasMany && minRows > 0}<p class="urf-hint">{t('upload.minimum', { count: minRows })}</p>{/if}
	{#if error && !modalOpen}<p class="urf-error" role="alert">{error}</p>{/if}
	{#if targets.length === 0 && !loading}<p class="urf-hint">{t('fields.noCollectionsAvailable')}</p>{/if}

	{#if modalOpen}
		<div class="urf-modal-layer">
			<button type="button" class="urf-backdrop" aria-label={t('fields.closeDialog')} onclick={() => closeModal()}></button>
			<dialog open class="urf-modal" aria-labelledby={`urf-modal-title-${path.replace(/[^a-zA-Z0-9_-]/g, '-')}`}>
				<header class="urf-modal-header">
					<div>
						<p class="urf-eyebrow">{resolveConfiguredLabel(field.label, translation.i18n.language, translation.i18n.fallbackLanguage, formatFieldLabel(field.name))}</p>
						<h2 id={`urf-modal-title-${path.replace(/[^a-zA-Z0-9_-]/g, '-')}`}>
							{modalMode === 'existing' ? t('upload.selectFileTitle') : t('upload.uploadNewTitle')}
						</h2>
					</div>
					<button type="button" class="urf-close" aria-label={t('general.close')} disabled={uploading} onclick={() => closeModal()}>×</button>
				</header>

				{#if polymorphic && targets.length > 1}
					<label class="urf-label" for={`upload-target-${path.replace(/[^a-zA-Z0-9_-]/g, '-')}`}>{t('fields.collection')}</label>
					<select
						id={`upload-target-${path.replace(/[^a-zA-Z0-9_-]/g, '-')}`}
						class="urf-control"
						value={activeTarget}
						disabled={loading || uploading}
					onchange={(event) => { activeTargetOverride = event.currentTarget.value; search = ''; selectedFile = null; createData = {}; createFields = []; createFieldsReady = false; }}
					>
						{#each targets as target (target.slug)}
							<option value={target.slug}>{targetLabel(target)}</option>
						{/each}
					</select>
				{/if}

				{#if error}<p class="urf-error" role="alert">{error}</p>{/if}

				{#if modalMode === 'existing'}
					<label class="urf-search-label">
						<span class="sr-only">{t('fields.searchFiles')}</span>
						<input
							class="urf-control"
							type="search"
							value={search}
							placeholder={t('fields.searchFiles')}
							disabled={loading || !activeTarget}
							oninput={(event) => (search = event.currentTarget.value)}
						/>
					</label>
					{#if loading}<p class="urf-status" role="status">{t('upload.loadingFiles')}</p>{/if}
					{#if !loading && docs.length === 0}<p class="urf-status">{t('upload.noFilesFound')}</p>{/if}
					{#if docs.length > 0}
						<ul class="urf-candidates" aria-label={t('fields.availableFiles')}>
							{#each docs as doc (`${activeTarget}:${String(doc.id ?? '')}`)}
								{@const candidateId = docId(doc)}
								{@const candidateRef = candidateId ? { relationTo: activeTarget, id: candidateId } : undefined}
								{@const preview = previewUrl(doc, activeTarget)}
								<li>
									<button
										type="button"
										class="urf-candidate"
										disabled={!candidateRef || Boolean(candidateRef && isSelected(candidateRef)) || Boolean(atMaxRows)}
										onclick={() => selectDoc(doc)}
									>
										{#if preview}<img class="urf-candidate-preview" src={preview} alt="" loading="lazy" />{:else}<span class="urf-file-icon" aria-hidden="true">FILE</span>{/if}
										<span class="urf-candidate-name">{displayName(doc, candidateId ?? t('collections.file'))}</span>
										<span class="urf-add-label">{candidateRef && isSelected(candidateRef) ? t('upload.selectedLabel') : hasMany ? t('upload.add') : t('general.select')}</span>
									</button>
								</li>
							{/each}
						</ul>
					{/if}
				{:else}
					{#if loading}<p class="urf-status" role="status">{t('upload.loadingRequiredFields')}</p>{/if}
						{#if createFields.length > 0}
						<fieldset class="urf-create-fields" disabled={uploading || loading}>
							<legend>{t('fields.requiredData')}</legend>
			<p class="urf-hint">{t('upload.requiredForCreate', { label: targetLabel(activeTargetMeta) || activeTarget })}</p>
							{#each createFields as targetField (targetField.name)}
								<UploadRequiredField
									field={targetField}
									value={getCreateData(targetField.name)}
									disabled={uploading || loading}
									oninput={(nextValue) => setCreateData(targetField.name, nextValue)}
								/>
							{/each}
						</fieldset>
					{/if}
					<div
						role="region"
						aria-label={t('upload.dropFile')}
						class="urf-dropzone"
						class:urf-dragging={dragging}
						ondragenter={(event) => { event.preventDefault(); dragging = true; }}
						ondragover={(event) => event.preventDefault()}
						ondragleave={(event) => { if (event.currentTarget === event.target) dragging = false; }}
						ondrop={onDrop}
					>
						<input
							bind:this={fileInput}
							class="urf-file-input"
							type="file"
							accept={accept}
							disabled={uploading || loading || !canCreate || createBlocked}
							onchange={(event) => acceptFiles((event.currentTarget as HTMLInputElement).files ?? [])}
						/>
						<span class="urf-upload-icon" aria-hidden="true">↑</span>
						<strong>{dragging ? t('upload.dropFile') : t('upload.dragFile')}</strong>
						<span>{t('upload.or')}</span>
						<button type="button" class="urf-button" disabled={uploading || loading || !canCreate} onclick={() => fileInput?.click()}>
							{t('upload.chooseFile')}
						</button>
						{#if accept}<small>{t('upload.allowedTypes', { types: accept })}</small>{/if}
					</div>
					{#if selectedFile}
						<div class="urf-file-summary">
							{#if visibleFilePreview}
								<img class="urf-file-preview" src={visibleFilePreview} alt={t('form.filePreview', { name: selectedFile.name })} />
							{:else}
								<span class="urf-file-icon" aria-hidden="true">FILE</span>
							{/if}
							<span><strong>{selectedFile.name}</strong><small>{selectedFile.type || t('upload.unknownType')} · {formatBytes(selectedFile.size)}</small></span>
							<button type="button" class="urf-remove-file" disabled={uploading} onclick={() => { selectedFile = null; }}>{t('upload.removeSelectedFile')}</button>
						</div>
					{/if}
					<footer class="urf-modal-footer">
						<button type="button" class="urf-button" disabled={uploading} onclick={() => closeModal()}>{t('general.cancel')}</button>
						<button type="button" class="urf-button urf-primary" 							disabled={!selectedFile || uploading || loading || !createFieldsReady || !canCreate || createBlocked || Boolean(atMaxRows)} onclick={uploadNewFile}>
							{uploading ? t('upload.uploading') : t('upload.uploadNewTitle')}
						</button>
					</footer>
				{/if}
			</dialog>
		</div>
	{/if}
</div>

<style>
	.urf { display: grid; gap: var(--admin-space-2); min-width: 0; }
	.urf-disabled { opacity: 0.7; }
	.urf-actions-row { display: flex; flex-wrap: wrap; align-items: center; gap: var(--admin-space-2); }
	.urf-button, .urf-icon-button, .urf-close, .urf-remove-file {
		border: 1px solid var(--admin-border);
		border-radius: var(--admin-radius-sm);
		background: var(--admin-bg);
		color: var(--admin-fg);
		padding: var(--admin-space-2) var(--admin-space-3);
		cursor: pointer;
	}
	.urf-button:disabled, .urf-icon-button:disabled, .urf-close:disabled { cursor: not-allowed; opacity: 0.55; }
	.urf-primary { border-color: var(--admin-accent); background: var(--admin-accent); color: white; }
	.urf-count, .urf-hint, .urf-status { color: var(--admin-fg-muted); font-size: 0.85rem; }
	.urf-hint, .urf-status, .urf-error { margin: 0; }
	.urf-error { color: var(--theme-error-600); font-size: 0.875rem; }
	.urf-selected, .urf-candidates { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 14rem), 1fr)); gap: var(--admin-space-2); padding: 0; margin: 0; list-style: none; }
	.urf-selected-item, .urf-candidate { box-sizing: border-box; display: flex; align-items: center; gap: var(--admin-space-2); min-width: 0; width: 100%; padding: var(--admin-space-2); border: 1px solid var(--admin-border); border-radius: var(--admin-radius-sm); background: var(--admin-bg); color: var(--admin-fg); text-align: left; }
	.urf-drag-handle { flex: 0 0 auto; padding: 0; border: 0; background: transparent; color: var(--admin-fg-muted); cursor: grab; touch-action: none; }
	.urf-candidate { min-height: 4.5rem; cursor: pointer; }
	.urf-candidate:hover:not(:disabled) { border-color: var(--admin-accent); }
	.urf-candidate:disabled { cursor: default; opacity: 0.6; }
	.urf-preview, .urf-candidate-preview, .urf-file-preview, .urf-file-icon { width: 3rem; height: 3rem; flex: 0 0 3rem; border-radius: var(--admin-radius-sm); object-fit: cover; }
	.urf-candidate-preview { width: 4rem; height: 4rem; flex-basis: 4rem; }
	.urf-file-preview { width: 4rem; height: 4rem; flex-basis: 4rem; }
	.urf-file-icon { display: grid; place-items: center; background: var(--admin-bg-muted, var(--admin-border)); color: var(--admin-fg-muted); font-size: 0.6rem; font-weight: 700; }
	.urf-selected-name, .urf-candidate-name { min-width: 0; flex: 1; overflow-wrap: anywhere; }
	.urf-selected-name small { display: block; margin-top: 0.15rem; color: var(--admin-fg-muted); }
	.urf-actions { display: flex; align-items: center; gap: var(--admin-space-1); }
	.urf-icon-button { padding: var(--admin-space-1) var(--admin-space-2); }
	.urf-remove { color: var(--theme-error-600); }
	.urf-add-label { color: var(--admin-accent); font-size: 0.85rem; white-space: nowrap; }
	.urf-modal-layer { position: fixed; z-index: 1000; inset: 0; display: grid; place-items: center; padding: 1rem; }
	.urf-backdrop { position: absolute; inset: 0; width: 100%; height: 100%; border: 0; background: rgb(0 0 0 / 65%); cursor: default; }
	.urf-modal { position: relative; display: grid; gap: var(--admin-space-3); box-sizing: border-box; width: min(52rem, 100%); max-height: min(85vh, 52rem); overflow: auto; padding: var(--admin-space-4); border: 1px solid var(--admin-border); border-radius: var(--admin-radius-md, 0.75rem); background: var(--admin-bg); color: var(--admin-fg); box-shadow: 0 1rem 3rem rgb(0 0 0 / 30%); }
	.urf-modal-header { display: flex; align-items: flex-start; justify-content: space-between; gap: var(--admin-space-3); }
	.urf-modal-header h2 { margin: 0; font-size: 1.25rem; }
	.urf-eyebrow { margin: 0 0 var(--admin-space-1); color: var(--admin-fg-muted); font-size: 0.8rem; }
	.urf-close { width: 2.25rem; height: 2.25rem; padding: 0; font-size: 1.5rem; line-height: 1; }
	.urf-label { font-size: 0.85rem; font-weight: 600; }
	.urf-search-label { display: block; }
	.urf-control { box-sizing: border-box; width: 100%; min-height: 2.5rem; padding: var(--admin-space-2); border: 1px solid var(--admin-border); border-radius: var(--admin-radius-sm); background: var(--admin-bg); color: var(--admin-fg); }
	.urf-control:focus, .urf-button:focus-visible, .urf-candidate:focus-visible { outline: 2px solid var(--admin-accent); outline-offset: 2px; }
	.urf-candidates { max-height: 55vh; overflow-y: auto; }
	.urf-dropzone { position: relative; display: grid; justify-items: center; gap: var(--admin-space-2); min-height: 15rem; padding: var(--admin-space-4); border: 2px dashed var(--admin-border); border-radius: var(--admin-radius-md, 0.75rem); text-align: center; }
	.urf-dragging { border-color: var(--admin-accent); background: color-mix(in srgb, var(--admin-accent) 8%, var(--admin-bg)); }
	.urf-dropzone small { color: var(--admin-fg-muted); overflow-wrap: anywhere; }
	.urf-file-input { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; clip-path: inset(50%); }
	.urf-upload-icon { display: grid; place-items: center; width: 3rem; height: 3rem; border: 1px solid var(--admin-border); border-radius: 50%; font-size: 1.75rem; }
	.urf-file-summary { display: flex; align-items: center; gap: var(--admin-space-2); padding: var(--admin-space-2); border: 1px solid var(--admin-border); border-radius: var(--admin-radius-sm); }
	.urf-file-summary > span:nth-child(2) { display: grid; flex: 1; min-width: 0; overflow-wrap: anywhere; }
	.urf-file-summary small { margin-top: 0.15rem; color: var(--admin-fg-muted); }
	.urf-remove-file { color: var(--theme-error-600); }
	.urf-modal-footer { display: flex; justify-content: flex-end; gap: var(--admin-space-2); }
	.urf-create-fields { display: grid; gap: var(--admin-space-2); min-width: 0; padding: var(--admin-space-3); border: 1px solid var(--admin-border); border-radius: var(--admin-radius-sm); }
	.urf-create-fields legend { padding: 0 var(--admin-space-1); font-size: 0.9rem; font-weight: 600; }

	.sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }
	@media (max-width: 560px) { .urf-modal { padding: var(--admin-space-3); } .urf-modal-footer { flex-direction: column-reverse; } .urf-modal-footer .urf-button { width: 100%; } }
</style>
