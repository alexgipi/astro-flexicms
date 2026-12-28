<script lang="ts">
	import { untrack } from 'svelte';
	import type { FormFieldMeta } from '@flexicms/core/admin/form-meta';
	import type { OpenFormDrawer } from '@flexicms/core/admin/form-drawer';
	import { moveSortableItem, sortableIndexes, sortableList, type SortableEvent } from '@flexicms/core/admin/sortable';
	import { getTranslation } from '../../svelte-i18n.svelte';
	import { resolveConfiguredLabel } from '@flexicms/core/flexi/labels';
	import type { CollectionLabels, ConfiguredLabel, FieldType } from '@flexicms/core/flexi/types';
	import UploadPickerDrawer from './UploadPickerDrawer.svelte';

	const translation = getTranslation();
	const { t } = translation;

	interface TargetField {
		name: string;
		type: FieldType;
		label: ConfiguredLabel;
		relationTo?: string | string[];
		hasMany?: boolean;
		components?: { Cell?: string };
	}

	interface Target {
		slug: string;
		label?: ConfiguredLabel;
		labels?: CollectionLabels;
		description?: ConfiguredLabel;
		canCreate: boolean;
		displayPreview: boolean;
		adminThumbnail?: string;
		mimeTypes?: string[];
		uploadThumbnailSize?: string;
		fields: TargetField[];
		defaultColumns: string[];
		relatedUseAsTitle: Record<string, string>;
		canTrash: boolean;
		canDeletePermanently: boolean;
		trashEnabled: boolean;
		draftsEnabled: boolean;
	}

	interface UploadRef {
		relationTo: string;
		id: string;
	}

	interface OptionsResponse {
		targets?: Target[];
		docs?: Record<string, unknown>[];
		selectedDocs?: Array<{ relationTo: string; doc: Record<string, unknown> }>;
		totalDocs?: number;
		totalPages?: number;
		hasPrevPage?: boolean;
		hasNextPage?: boolean;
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
		openFormDrawer?: OpenFormDrawer;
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
		openFormDrawer = undefined,
		oninput,
	}: Props = $props();

	function targetLabel(target: Target | undefined): string {
		return resolveConfiguredLabel(
			target?.labels?.singular ?? target?.label,
			translation.i18n.language,
			translation.i18n.fallbackLanguage,
			target?.slug ?? '',
		);
	}

	let targets = $state<Target[]>([]);
	let hydratedDocs = $state<Record<string, Record<string, unknown>>>({});
	let loading = $state(false);
	let error = $state('');
	let pickerOpen = $state(false);
	let activeTargetOverride = $state('');
	let dragging = $state(false);
	let dragDepth = 0;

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
	const activeTarget = $derived(activeTargetOverride || declaredTargets[0] || '');
	const activeTargetMeta = $derived(targets.find((target) => target.slug === activeTarget));
	const canCreate = $derived(activeTargetMeta?.canCreate === true);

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
	const selectionKey = $derived(selected.map(refKey).join('|'));
	const atMaxRows = $derived(hasMany && maxRows !== undefined && selected.length >= maxRows);

	function refKey(ref: UploadRef): string {
		return `${ref.relationTo}:${ref.id}`;
	}

	function docId(doc: Record<string, unknown> | undefined): string | undefined {
		return idFrom(doc?.id);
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

	function remove(index: number) {
		if (selected.length <= minRows) return;
		emitRefs(selected.filter((_, itemIndex) => itemIndex !== index));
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

	function formatFilesize(bytes: number): string {
		if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
		const units = ['B', 'KB', 'MB', 'GB', 'TB'];
		const index = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
		if (index === 0) return `${Math.round(bytes)} B`;
		const value = bytes / 1024 ** index;
		return `${value < 10 ? Number(value.toFixed(1)) : Math.round(value)}${units[index]}`;
	}

	function docMeta(doc: Record<string, unknown> | undefined): string {
		if (!doc) return '';
		const parts: string[] = [];
		if (typeof doc.filesize === 'number') parts.push(formatFilesize(doc.filesize));
		if (typeof doc.width === 'number' && typeof doc.height === 'number') parts.push(`${doc.width}x${doc.height}`);
		if (typeof doc.mimeType === 'string' && doc.mimeType) parts.push(doc.mimeType);
		return parts.join(' — ');
	}

	function fileExtension(doc: Record<string, unknown> | undefined, fallbackId: string): string {
		const name = typeof doc?.filename === 'string' && doc.filename ? doc.filename : fallbackId;
		const extension = name.includes('.') ? name.split('.').pop() ?? '' : '';
		return (extension || 'FILE').slice(0, 5).toUpperCase();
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
		const filePath = `/api/${encodeURIComponent(targetSlug)}/${encodeURIComponent(docIdValue)}/file/${encodeURIComponent(filename)}`;
		return sizeName ? `${filePath}?size=${encodeURIComponent(sizeName)}` : filePath;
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
		return hydratedDocs[refKey(ref)] ?? populatedDoc(ref);
	}

	function rememberDoc(ref: UploadRef, doc: Record<string, unknown>) {
		const storedId = docId(doc) ?? ref.id;
		hydratedDocs = { ...hydratedDocs, [refKey({ ...ref, id: storedId })]: { ...doc, id: storedId } };
	}

	function requestBody(): Record<string, unknown> {
		return untrack(() => ({
			ownerCollection,
			fieldPath: path,
			data,
			siblingData: sibling,
			operation: mode === 'create' ? 'create' : 'update',
			...(id === undefined ? {} : { id }),
		}));
	}

	async function requestOptions(body: Record<string, unknown>, signal?: AbortSignal): Promise<OptionsResponse> {
		// `data`/`siblingData` son proxies `$state` del draft: serializarlos fuera
		// de tracking evita que el efecto registre cada campo del formulario como
		// dependencia y refetchee las opciones en cada tecla.
		const serialized = untrack(() => JSON.stringify(body));
		const response = await fetch('/api/admin/upload-field/options', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			signal,
			body: serialized,
		});
		if (!response.ok) {
			const payload = await response.json().catch(() => null) as { error?: unknown; errors?: Array<{ message?: unknown }> } | null;
			const message = typeof payload?.error === 'string'
				? payload.error
				: typeof payload?.errors?.[0]?.message === 'string'
					? payload.errors[0].message
					: `No se pudieron cargar las opciones (${response.status}).`;
			throw new Error(message);
		}
		return await response.json() as OptionsResponse;
	}

	function mergeHydrated(result: OptionsResponse) {
		const next = { ...hydratedDocs };
		for (const item of Array.isArray(result.selectedDocs) ? result.selectedDocs : []) {
			const itemId = docId(item.doc);
			if (typeof item.relationTo === 'string' && itemId) {
				next[refKey({ relationTo: item.relationTo, id: itemId })] = item.doc;
			}
		}
		hydratedDocs = next;
	}

	async function hydrateRefs(refs: UploadRef[]) {
		if (refs.length === 0) return;
		try {
			const result = await requestOptions({
				...requestBody(),
				selected: refs.map(({ relationTo, id: refId }) => ({ relationTo, id: refId })),
			});
			mergeHydrated(result);
		} catch {
			// Se conserva el documento optimista hasta el siguiente refresco.
		}
	}

	$effect(() => {
		const currentSelection = selectionKey;
		void currentSelection;
		if (typeof window === 'undefined') return;
		const controller = new AbortController();
		const selectedRefs = untrack(() => selected.map(({ relationTo, id: refId }) => ({ relationTo, id: refId })));
		loading = true;
		requestOptions({ ...requestBody(), selected: selectedRefs }, controller.signal)
			.then((result) => {
				if (controller.signal.aborted) return;
				const availableTargets = Array.isArray(result.targets) ? result.targets : [];
				targets = availableTargets;
				if (availableTargets.length > 0 && !availableTargets.some((target) => target.slug === activeTarget)) {
					activeTargetOverride = availableTargets[0].slug;
				}
				mergeHydrated(result);
				error = '';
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

	function openCreate(initialFiles: File[] = [], returnFocus?: HTMLElement) {
		if (disabled || !openFormDrawer || !activeTargetMeta?.canCreate || atMaxRows) return;
		const targetSlug = activeTarget;
		pickerOpen = false;
		openFormDrawer({
			...(ownerCollection ? { ownerCollection } : {}),
			...(id === undefined || id === null ? {} : { ownerId: String(id) }),
			ownerMode: mode,
			fieldPath: path,
			fieldType: 'upload',
			targetCollection: targetSlug,
			action: 'create',
			data,
			siblingData: sibling,
			bulkUpload: hasMany,
			...(initialFiles.length > 0 ? { initialFiles } : {}),
			returnFocus: returnFocus ?? (typeof document !== 'undefined' ? document.activeElement as HTMLElement : undefined),
			callbacks: {
				onCreated: (doc) => {
					const createdId = docId(doc);
					if (!createdId) return;
					const ref = { relationTo: targetSlug, id: createdId };
					rememberDoc(ref, doc);
					emitRefs(hasMany ? [...selected, ref] : [ref]);
					void hydrateRefs([ref]);
				},
				onCreatedMany: (docs) => {
					const created = docs
						.map((doc) => ({ doc, id: docId(doc) }))
						.filter((item): item is { doc: Record<string, unknown>; id: string } => Boolean(item.id));
					if (created.length === 0) return;
					const remaining = maxRows === undefined ? created.length : Math.max(0, maxRows - selected.length);
					const additions = created.slice(0, remaining).map((item) => {
						const ref = { relationTo: targetSlug, id: item.id };
						rememberDoc(ref, item.doc);
						return ref;
					});
					if (additions.length === 0) return;
					emitRefs(hasMany ? [...selected, ...additions] : [additions[0]]);
					void hydrateRefs(additions);
				},
			},
		});
	}

	function openEdit(ref: UploadRef, returnFocus?: HTMLElement) {
		if (disabled || !openFormDrawer) return;
		openFormDrawer({
			...(ownerCollection ? { ownerCollection } : {}),
			...(id === undefined || id === null ? {} : { ownerId: String(id) }),
			ownerMode: mode,
			fieldPath: path,
			fieldType: 'upload',
			targetCollection: ref.relationTo,
			action: 'edit',
			targetId: ref.id,
			data,
			siblingData: sibling,
			returnFocus: returnFocus ?? (typeof document !== 'undefined' ? document.activeElement as HTMLElement : undefined),
			callbacks: {
				onSaved: (doc) => {
					rememberDoc(ref, doc);
					void hydrateRefs([ref]);
				},
				onDeleted: (deletedId) => {
					const next = selected.filter((item) => !(item.relationTo === ref.relationTo && item.id === deletedId));
					const key = `${ref.relationTo}:${deletedId}`;
					if (key in hydratedDocs) {
						const { [key]: _removed, ...rest } = hydratedDocs;
						hydratedDocs = rest;
					}
					emitRefs(next);
				},
			},
		});
	}

	async function fetchPickerDocs(params: { page: number; limit: number; search: string }) {
		const result = await requestOptions({
			...requestBody(),
			relationTo: untrack(() => activeTarget),
			...(params.search ? { search: params.search } : {}),
			page: params.page,
			limit: params.limit,
			pagination: true,
		});
		return {
			docs: Array.isArray(result.docs) ? result.docs : [],
			totalDocs: result.totalDocs,
			totalPages: result.totalPages,
			hasPrevPage: result.hasPrevPage,
			hasNextPage: result.hasNextPage,
		};
	}

	function selectPickedDocs(docs: Record<string, unknown>[]) {
		if (!activeTarget) return;
		const picked: UploadRef[] = [];
		for (const doc of docs) {
			const pickedId = docId(doc);
			if (!pickedId) continue;
			const ref = { relationTo: activeTarget, id: pickedId };
			rememberDoc(ref, doc);
			if (!isSelected(ref) && !picked.some((item) => item.id === ref.id)) picked.push(ref);
		}
		if (!hasMany) {
			const doc = docs.find((item) => docId(item) !== undefined);
			const pickedId = docId(doc);
			if (!activeTarget || !pickedId) return;
			emitRefs([{ relationTo: activeTarget, id: pickedId }]);
			pickerOpen = false;
			return;
		}
		if (picked.length === 0) return;
		const next = [...selected, ...picked];
		emitRefs(maxRows !== undefined ? next.slice(0, maxRows) : next);
	}

	function selectPickedDoc(doc: Record<string, unknown>) {
		selectPickedDocs([doc]);
	}

	function unselectPickedDocs(docs: Record<string, unknown>[]) {
		const ids = new Set(docs.map((doc) => docId(doc)).filter((docIdValue): docIdValue is string => Boolean(docIdValue)));
		if (ids.size === 0) return;
		emitRefs(selected.filter((ref) => !(ref.relationTo === activeTarget && ids.has(ref.id))));
	}

	function unselectPickedDoc(doc: Record<string, unknown>) {
		unselectPickedDocs([doc]);
	}

	function canDropFiles(): boolean {
		return !disabled && canCreate && !atMaxRows && !pickerOpen && Boolean(openFormDrawer);
	}

	function onDragEnter(event: DragEvent) {
		if (!canDropFiles()) return;
		event.preventDefault();
		dragDepth += 1;
		dragging = true;
	}

	function onDragOver(event: DragEvent) {
		if (!canDropFiles()) return;
		event.preventDefault();
		if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
	}

	function onDragLeave(event: DragEvent) {
		if (!canDropFiles()) return;
		event.preventDefault();
		dragDepth = Math.max(0, dragDepth - 1);
		if (dragDepth === 0) dragging = false;
	}

	function onDrop(event: DragEvent) {
		if (!canDropFiles()) return;
		event.preventDefault();
		dragDepth = 0;
		dragging = false;
		const files = event.dataTransfer?.files ? Array.from(event.dataTransfer.files) : [];
		if (files.length === 0) return;
		openCreate(hasMany ? files : [files[0]]);
	}
</script>

<div
	class="urf"
	class:urf-disabled={disabled}
	role="group"
	ondragenter={onDragEnter}
	ondragover={onDragOver}
	ondragleave={onDragLeave}
	ondrop={onDrop}
>
	{#if polymorphic && targets.length > 1}
		<label class="urf-target">
			<span>{t('fields.collection')}</span>
			<select
				value={activeTarget}
				disabled={disabled || loading}
				onchange={(event) => {
					activeTargetOverride = event.currentTarget.value;
					pickerOpen = false;
				}}
			>
				{#each targets as target (target.slug)}
					<option value={target.slug}>{targetLabel(target)}</option>
				{/each}
			</select>
		</label>
	{/if}

	{#if selected.length > 0}
		<ul
			class="urf-list"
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
				{@const meta = docMeta(doc)}
				{@const name = displayName(doc, ref.id)}
				<li class="urf-card" class:urf-card--dragging={dragging}>
					{#if hasMany && sortable}
						<button
							type="button"
							class="urf-drag-handle"
							disabled={disabled}
							aria-label={t('fields.dragRow')}
							title={t('fields.dragToReorder')}
						>⠿</button>
					{/if}
					{#if preview}
						<a
							class="urf-card-thumb"
							href={preview}
							target="_blank"
							rel="noopener noreferrer"
							aria-label={name}
						>
							<img src={preview} alt="" loading="lazy" />
						</a>
					{:else}
						<span class="urf-card-thumb urf-card-thumb--placeholder" aria-hidden="true">{fileExtension(doc, ref.id)}</span>
					{/if}
					<div class="urf-card-details">
						{#if preview}
							<a class="urf-card-filename" href={preview} target="_blank" rel="noopener noreferrer" title={name}>{name}</a>
						{:else}
							<span class="urf-card-filename" title={name}>{name}</span>
						{/if}
						{#if meta}<p class="urf-card-meta">{meta}</p>{/if}
						{#if polymorphic}
							<span class="urf-card-collection">{targetLabel(targets.find((target) => target.slug === ref.relationTo)) || ref.relationTo}</span>
						{/if}
					</div>
					<div class="urf-card-actions">
						<button
							type="button"
							class="urf-icon-button"
							aria-label={`${t('fields.editDocument')}: ${name}`}
							title={t('fields.editDocument')}
							disabled={disabled || !openFormDrawer}
							onclick={(event) => openEdit(ref, event.currentTarget)}
						>
							<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true">
								<path d="M9.68531 4.62938H5.2634C4.92833 4.62938 4.60698 4.76248 4.37004 4.99942C4.13311 5.23635 4 5.5577 4 5.89278V14.7366C4 15.0717 4.13311 15.393 4.37004 15.63C4.60698 15.8669 4.92833 16 5.2634 16H14.1072C14.4423 16 14.7636 15.8669 15.0006 15.63C15.2375 15.393 15.3706 15.0717 15.3706 14.7366V10.3147M13.7124 4.39249C13.9637 4.14118 14.3046 4 14.66 4C15.0154 4 15.3562 4.14118 15.6075 4.39249C15.8588 4.6438 16 4.98464 16 5.34004C16 5.69544 15.8588 6.03629 15.6075 6.28759L9.91399 11.9817C9.76399 12.1316 9.57868 12.2413 9.37515 12.3008L7.56027 12.8314C7.50591 12.8472 7.44829 12.8482 7.39344 12.8341C7.33859 12.8201 7.28853 12.7915 7.24849 12.7515C7.20845 12.7115 7.17991 12.6614 7.16586 12.6066C7.15181 12.5517 7.15276 12.4941 7.16861 12.4397L7.69924 10.6249C7.75896 10.4215 7.86888 10.2364 8.01888 10.0866L13.7124 4.39249Z" />
							</svg>
						</button>
						<button
							type="button"
							class="urf-icon-button"
							aria-label={`${t('form.removeFile')}: ${name}`}
							title={t('form.removeFile')}
							disabled={disabled || selected.length <= minRows}
							onclick={() => remove(index)}
						>
							<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true">
								<path d="M14 6L6 14M6 6L14 14" />
							</svg>
						</button>
					</div>
				</li>
			{/each}
		</ul>
	{/if}

	{#if selected.length === 0 || hasMany}
		<div class="urf-dropzone" class:urf-dragover={dragging}>
			<div class="urf-dropzone-content">
				<div class="urf-dropzone-buttons">
					{#if canCreate}
						<button
							type="button"
							class="urf-pill"
							disabled={disabled || loading || !openFormDrawer}
							onclick={(event) => openCreate([], event.currentTarget)}
						>
							{t('collections.createNew')}
						</button>
						<span class="urf-or">{t('upload.or')}</span>
					{/if}
					<button
						type="button"
						class="urf-pill"
						disabled={disabled || loading || !activeTargetMeta}
						onclick={() => (pickerOpen = true)}
					>
						{t('upload.selectExisting')}
					</button>
				</div>
				{#if canCreate}
					<p class="urf-drag-text">{t('upload.or')} {t('upload.dragAndDrop')}</p>
				{/if}
			</div>
		</div>
	{/if}

	{#if hasMany}
		<div class="urf-meta-row">
			<span class="urf-count">{t('upload.selectedCount', { count: selected.length })}{maxRows !== undefined ? ` / ${maxRows}` : ''}</span>
			{#if minRows > 0}<span class="urf-hint">{t('upload.minimum', { count: minRows })}</span>{/if}
		</div>
	{/if}
	{#if error}<p class="urf-error" role="alert">{error}</p>{/if}
	{#if targets.length === 0 && !loading}<p class="urf-hint">{t('fields.noCollectionsAvailable')}</p>{/if}
</div>

{#if pickerOpen && activeTargetMeta}
	<UploadPickerDrawer
		open={pickerOpen}
		target={activeTargetMeta}
		label={targetLabel(activeTargetMeta) || activeTarget}
		selectedIds={selected.filter((ref) => ref.relationTo === activeTarget).map((ref) => ref.id)}
		multiple={hasMany}
		fetchDocs={fetchPickerDocs}
		onpick={selectPickedDoc}
		onunpick={unselectPickedDoc}
		onpickmany={selectPickedDocs}
		onunpickmany={unselectPickedDocs}
		oncreate={() => {
			pickerOpen = false;
			openCreate([]);
		}}
		onclose={() => (pickerOpen = false)}
	/>
{/if}

<style>
	.urf {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 5px;
		min-width: 0;
		color: var(--theme-elevation-800);
		font-size: 13px;
		line-height: 20px;
	}

	.urf-disabled {
		opacity: 0.6;
	}

	.urf-target {
		display: grid;
		gap: 4px;
		color: var(--theme-elevation-450);
		font-size: 12px;
	}

	.urf-target select {
		box-sizing: border-box;
		width: 100%;
		height: 32px;
		padding: 0 10px;
		border: 1px solid var(--theme-elevation-150);
		border-radius: 3px;
		background: var(--theme-elevation-0);
		color: var(--theme-elevation-800);
		font: inherit;
		font-size: 13px;
	}

	.urf-target select:focus {
		border-color: var(--theme-elevation-400);
		outline: none;
	}

	.urf-list {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 5px;
		min-width: 0;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.urf-card {
		display: flex;
		align-items: center;
		gap: 10px;
		box-sizing: border-box;
		width: 100%;
		min-width: 0;
		max-width: 100%;
		min-height: 62px;
		padding: 10px;
		border: 1px solid var(--theme-elevation-150);
		border-radius: 3px;
		background: var(--theme-elevation-50);
	}

	.urf-card--dragging {
		border-color: var(--theme-success-500);
	}

	.urf-drag-handle {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		flex: 0 0 auto;
		width: 20px;
		padding: 0;
		border: 0;
		background: transparent;
		color: var(--theme-elevation-450);
		font-size: 14px;
		cursor: grab;
		touch-action: none;
	}

	.urf-card-thumb {
		display: block;
		flex: 0 0 40px;
		width: 40px;
		height: 40px;
		overflow: hidden;
		border-radius: 3px;
		background: var(--theme-elevation-100);
	}

	.urf-card-thumb img {
		display: block;
		width: 100%;
		height: 100%;
		object-fit: cover;
	}

	.urf-card-thumb--placeholder {
		display: grid;
		place-items: center;
		color: var(--theme-elevation-450);
		font-size: 10px;
		font-weight: 700;
		letter-spacing: 0.02em;
	}

	.urf-card-details {
		display: flex;
		flex: 1 1 auto;
		flex-direction: column;
		min-width: 0;
	}

	.urf-card-filename {
		display: block;
		min-width: 0;
		max-width: 100%;
		overflow: hidden;
		color: var(--theme-elevation-800);
		font-size: 13px;
		font-weight: 400;
		line-height: 20px;
		text-decoration: none;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	a.urf-card-filename:hover {
		text-decoration: underline;
	}

	.urf-card-meta {
		margin: 0;
		min-width: 0;
		max-width: 100%;
		overflow: hidden;
		color: var(--theme-elevation-500);
		font-size: 13px;
		line-height: 20px;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.urf-card-collection {
		min-width: 0;
		max-width: 100%;
		overflow: hidden;
		color: var(--theme-elevation-450);
		font-size: 12px;
		line-height: 16px;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.urf-card-actions {
		display: flex;
		flex: 0 0 auto;
		align-items: center;
		gap: 0;
	}

	.urf-icon-button {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 24px;
		height: 24px;
		padding: 0;
		border: 1px solid transparent;
		border-radius: 3px;
		background: transparent;
		color: var(--theme-elevation-800);
		cursor: pointer;
	}

	.urf-icon-button:hover:not(:disabled) {
		background: var(--theme-elevation-150);
	}

	.urf-icon-button:disabled {
		opacity: 0.45;
		cursor: not-allowed;
	}

	.urf-icon-button svg {
		width: 20px;
		height: 20px;
		fill: none;
		stroke: currentColor;
		stroke-width: 1;
		stroke-linecap: square;
		stroke-linejoin: miter;
	}

	.urf-dropzone {
		display: flex;
		align-items: center;
		box-sizing: border-box;
		width: 100%;
		min-height: 62px;
		padding: 18px 20px;
		border: 1px dotted var(--theme-elevation-400);
		border-radius: 3px;
		transition: border-color 0.1s ease, background 0.1s ease;
	}

	.urf-dragover {
		border-color: var(--theme-success-500);
		background: var(--theme-success-150);
	}

	.urf-dropzone-content {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
		width: 100%;
	}

	.urf-dropzone-buttons {
		display: flex;
		align-items: center;
		gap: 10px;
	}

	.urf-pill {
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
		line-height: 22px;
		white-space: nowrap;
		cursor: pointer;
	}

	.urf-pill:hover:not(:disabled) {
		background: var(--theme-elevation-100);
	}

	.urf-pill:disabled {
		opacity: 0.55;
		cursor: not-allowed;
	}

	.urf-or,
	.urf-drag-text {
		margin: 0;
		color: var(--theme-elevation-500);
		font-size: 13px;
		line-height: 20px;
		text-transform: lowercase;
	}

	.urf-drag-text {
		white-space: nowrap;
	}

	.urf-meta-row {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px;
	}

	.urf-count,
	.urf-hint {
		margin: 0;
		color: var(--theme-elevation-450);
		font-size: 12px;
		line-height: 16px;
	}

	.urf-error {
		margin: 0;
		color: var(--theme-error-600);
		font-size: 13px;
	}

	.urf-pill:focus-visible,
	.urf-icon-button:focus-visible,
	.urf-drag-handle:focus-visible,
	.urf-card-thumb:focus-visible,
	.urf-card-filename:focus-visible {
		outline: 2px solid var(--theme-elevation-400);
		outline-offset: 2px;
	}

	@media (max-width: 560px) {
		.urf-dropzone-content {
			flex-wrap: wrap;
		}

		.urf-drag-text {
			white-space: normal;
		}
	}
</style>
