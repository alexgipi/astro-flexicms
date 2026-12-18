<script lang="ts">
	import { tick, untrack } from 'svelte';
	import { sortableIndexes, sortableList, type SortableEvent } from '@flexicms/core/admin/sortable';
	import { TREE_LEVEL_MARKER } from '@flexicms/core/admin/collection-tree';
	import type { FormFieldMeta } from '@flexicms/core/admin/form-meta';
	import type { OpenFormDrawer } from '@flexicms/core/admin/form-drawer';
	import { getTranslation } from '../../svelte-i18n.svelte';
	import { resolveConfiguredLabel } from '@flexicms/core/flexi/labels';
	import type { CollectionLabels, ConfiguredLabel } from '@flexicms/core/flexi/types';
	const translation = getTranslation();
	const { t } = translation;

	interface Target {
		slug: string;
		label?: ConfiguredLabel;
		labels?: CollectionLabels;
		canCreate?: boolean;
	}

	interface RelationshipRef {
		relationTo: string;
		id: string;
	}

	interface OptionsResponse {
		targets: Target[];
		docs: Record<string, unknown>[];
		selectedDocs: Array<{ relationTo: string; doc: Record<string, unknown>; canEdit?: boolean }>;
		treeLevels?: Record<string, number>;
	}

	interface CachedOptions {
		docs: Record<string, unknown>[];
		treeLevels: Record<string, number>;
		fetchedAt: number;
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
		ownerGlobal?: string;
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
		ownerGlobal = '',
		openFormDrawer = undefined,
		oninput,
	}: Props = $props();

	function targetLabel(target: Target | undefined): string {
		return resolveConfiguredLabel(target?.labels?.singular ?? target?.label, translation.i18n.language, translation.i18n.fallbackLanguage, target?.slug ?? '');
	}

	let targets = $state<Target[]>([]);
	let targetsRequested = $state(false);
	let docs = $state<Record<string, unknown>[]>([]);
	let treeLevels = $state<Record<string, number>>({});
	let optionsCache = $state<Record<string, CachedOptions>>({});
	let cacheVersion = $state(0);
	let hydratedDocs = $state<Record<string, Record<string, unknown>>>({});
	let hydrationAttempted = $state<Record<string, boolean>>({});
	let hydratingRefs = $state<Record<string, boolean>>({});
	let activeTarget = $state('');
	let search = $state('');
	let dropdownOpen = $state(false);
	let loading = $state(false);
	let error = $state('');
	let controlElement: HTMLDivElement | undefined = $state();
	let searchElement: HTMLInputElement | undefined = $state();
	let reorderAnnouncement = $state('');

	/** Antigüedad máxima del cache antes de revalidar en silencio (ms). */
	const REVALIDATE_AFTER_MS = 30_000;

	const polymorphic = $derived(Array.isArray(field.relationTo));
	const hasMany = $derived(field.hasMany === true);
	const sortable = $derived(field.isSortable !== false);
	const declaredTargets = $derived(
		Array.isArray(field.relationTo)
			? field.relationTo.filter((target): target is string => typeof target === 'string')
			: typeof field.relationTo === 'string'
				? [field.relationTo]
				: [],
	);
	const target = $derived(activeTarget || declaredTargets[0] || '');
	// Todas las opciones permanecen visibles, también la seleccionada: el
	// checkbox muestra el estado en lugar de ocultar la fila.
	const availableDocs = $derived(docs.filter((doc) => idFrom(doc.id) !== undefined));
	const pickerId = $derived(`relationship-options-${path.replace(/[^a-zA-Z0-9_-]/g, '-')}`);
	const selected = $derived.by(() => {
		const items = hasMany
			? (Array.isArray(value) ? value : [])
			: value === null || value === undefined || value === '' ? [] : [value];
		const refs = items.map(parseRef).filter((ref): ref is RelationshipRef => Boolean(ref));
		return refs.filter((ref, index) => refs.findIndex((item) => item.relationTo === ref.relationTo && item.id === ref.id) === index);
	});

	function idFrom(raw: unknown): string | undefined {
		if (raw === null || raw === undefined || raw === '') return undefined;
		if (typeof raw === 'object' && !Array.isArray(raw)) {
			const nestedId = (raw as Record<string, unknown>).id;
			return nestedId === null || nestedId === undefined || nestedId === '' ? undefined : String(nestedId);
		}
		return typeof raw === 'string' || typeof raw === 'number' ? String(raw) : undefined;
	}

	function parseRef(raw: unknown): RelationshipRef | undefined {
		if (polymorphic) {
			if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
			const ref = raw as Record<string, unknown>;
			const relationTo = ref.relationTo;
			const refId = idFrom(ref.value);
			return typeof relationTo === 'string' && refId ? { relationTo, id: refId } : undefined;
		}
		const relationTo = declaredTargets[0];
		const refId = idFrom(raw);
		return relationTo && refId ? { relationTo, id: refId } : undefined;
	}

	function emitRefs(refs: RelationshipRef[]) {
		if (hasMany) {
			oninput(path, refs.map((ref) => polymorphic ? { relationTo: ref.relationTo, value: ref.id } : ref.id));
			return;
		}
		const ref = refs[0];
		oninput(path, ref ? (polymorphic ? { relationTo: ref.relationTo, value: ref.id } : ref.id) : (polymorphic ? null : ''));
	}

	function refKey(ref: RelationshipRef): string {
		return `${ref.relationTo}:${ref.id}`;
	}

	function isSelected(ref: RelationshipRef): boolean {
		return selected.some((item) => item.relationTo === ref.relationTo && item.id === ref.id);
	}

	function selectDoc(doc: Record<string, unknown>, relationTo = target) {
		const docId = idFrom(doc.id);
		if (!relationTo || !docId) return;
		const ref = { relationTo, id: docId };
		if (isSelected(ref)) {
			// En single, volver a pulsar la seleccionada la mantiene (comportamiento
			// de radio); en multiple actúa como desmarcar el checkbox.
			if (!hasMany) {
				dropdownOpen = false;
				void tick().then(() => controlElement?.querySelector<HTMLButtonElement>('.rf-caret')?.focus());
			} else {
				emitRefs(selected.filter((item) => refKey(item) !== refKey(ref)));
			}
			return;
		}
		emitRefs(hasMany ? [...selected, ref] : [ref]);
		if (!hasMany) {
			dropdownOpen = false;
			void tick().then(() => controlElement?.querySelector<HTMLButtonElement>('.rf-caret')?.focus());
		}
	}

	function remove(index: number) {
		emitRefs(selected.filter((_, selectedIndex) => selectedIndex !== index));
	}

	function reorder(from: number, to: number) {
		if (!sortable || from < 0 || to < 0 || from >= selected.length || to >= selected.length || from === to) return;
		const next = [...selected];
		const [item] = next.splice(from, 1);
		next.splice(to, 0, item);
		emitRefs(next);
		reorderAnnouncement = t('notifications.selectionMoved', { label: selectedTitle(item), position: to + 1, count: selected.length });
	}

	function onSortableEnd(event: SortableEvent) {
		const { oldIndex, newIndex } = sortableIndexes(event);
		if (oldIndex !== undefined && newIndex !== undefined) reorder(oldIndex, newIndex);
	}

	function onTagKeydown(event: KeyboardEvent, index: number) {
		if (event.target !== event.currentTarget || !event.altKey) return;
		if (event.key === 'ArrowUp') {
			event.preventDefault();
			reorder(index, index - 1);
		} else if (event.key === 'ArrowDown') {
			event.preventDefault();
			reorder(index, index + 1);
		}
	}

	function docTitle(doc: Record<string, unknown> | undefined, fallback: string, relationTo?: string): string {
		if (!doc) return fallback;
		const title = doc.__flexicmsTitle;
		if (typeof title === 'string' && title.trim()) return title;
		const configuredTitle = relationTo ? doc[field.relationTitleFields?.[relationTo] ?? ''] : undefined;
		if ((typeof configuredTitle === 'string' || typeof configuredTitle === 'number') && String(configuredTitle).trim()) {
			return String(configuredTitle);
		}
		for (const key of ['title', 'name', 'label', 'email']) {
			const candidate = doc[key];
			if (typeof candidate === 'string' && candidate.trim()) return candidate;
		}
		return fallback;
	}

	function optionSelected(doc: Record<string, unknown>): boolean {
		const docId = idFrom(doc.id);
		return Boolean(docId && isSelected({ relationTo: target, id: docId }));
	}

	function optionTitle(doc: Record<string, unknown>): string {
		return docTitle(doc, idFrom(doc.id) ?? '', target);
	}

	/** Guiones de nivel del árbol, separados del título: `— — [x] T-shirts`. */
	function optionIndent(doc: Record<string, unknown>): string {
		const level = treeLevels[String(doc.id)] ?? 0;
		return level > 0 ? TREE_LEVEL_MARKER.repeat(level) : '';
	}

	function populatedDoc(ref: RelationshipRef): Record<string, unknown> | undefined {
		const rawValue = initialValue === undefined ? value : initialValue;
		const rawItems = hasMany ? (Array.isArray(rawValue) ? rawValue : []) : rawValue === null || rawValue === undefined || rawValue === '' ? [] : [rawValue];
		for (const raw of rawItems) {
			const rawRef = parseRef(raw);
			if (!rawRef || refKey(rawRef) !== refKey(ref)) continue;
			const candidate = polymorphic && raw && typeof raw === 'object' && !Array.isArray(raw)
				? (raw as Record<string, unknown>).value
				: raw;
			if (candidate && typeof candidate === 'object' && !Array.isArray(candidate) && idFrom(candidate) === ref.id) {
				return candidate as Record<string, unknown>;
			}
		}
		return undefined;
	}

	function selectedDoc(ref: RelationshipRef): Record<string, unknown> | undefined {
		return hydratedDocs[refKey(ref)] ?? populatedDoc(ref) ?? docs.find((doc) => idFrom(doc.id) === ref.id && target === ref.relationTo);
	}

	function canEdit(ref: RelationshipRef): boolean {
		return !hydrationAttempted[refKey(ref)] || selectedDocsEditable[refKey(ref)] === true;
	}

	let selectedDocsEditable = $state<Record<string, boolean>>({});

	function selectedTitle(ref: RelationshipRef): string {
		const key = refKey(ref);
		const title = docTitle(selectedDoc(ref), '', ref.relationTo);
		if (title.trim()) return title;
		return hydratingRefs[key] ? t('fields.loading') : ref.id;
	}

	async function togglePicker() {
		if (disabled) return;
		if (dropdownOpen) {
			dropdownOpen = false;
			return;
		}
		activeTarget = activeTarget || declaredTargets[0] || '';
		search = '';
		error = '';
		dropdownOpen = true;
		await tick();
		searchElement?.focus();
	}

	/** Click en cualquier zona libre del selector abre/cierra el dropdown. */
	function onControlClick(event: MouseEvent) {
		if (disabled) return;
		const node = event.target instanceof Element ? event.target : undefined;
		if (node?.closest('button, input, select, .rf-tag')) return;
		togglePicker();
	}

	function rememberDoc(ref: RelationshipRef, doc: Record<string, unknown>) {
		const docId = idFrom(doc.id) ?? ref.id;
		const enriched = { ...doc };
		if (typeof field.relationTitleFields?.[ref.relationTo] === 'string') {
			const title = enriched[field.relationTitleFields[ref.relationTo]];
			if (typeof title === 'string' || typeof title === 'number') enriched.__flexicmsTitle = String(title);
		}
		hydratedDocs = { ...hydratedDocs, [refKey({ ...ref, id: docId })]: enriched };
	}

	/** El cache de opciones caduca al crear/borrar docs desde el drawer. */
	function invalidateOptions() {
		cacheVersion++;
	}

	function openEdit(ref: RelationshipRef, event: MouseEvent, index: number) {
		if (disabled || !openFormDrawer || !canEdit(ref)) return;
		openFormDrawer({
			...(ownerCollection ? { ownerCollection } : {}),
			...(ownerGlobal ? { ownerGlobal } : {}),
			...(id === undefined ? {} : { ownerId: String(id) }),
			ownerMode: mode,
			fieldPath: path,
			fieldType: 'relationship',
			targetCollection: ref.relationTo,
			action: 'edit',
			targetId: ref.id,
			data,
			siblingData: sibling,
			returnFocus: event.currentTarget as HTMLElement,
			callbacks: {
				onSaved: (doc) => rememberDoc(ref, doc),
				onDeleted: () => {
					remove(index);
					invalidateOptions();
				},
			},
		});
	}

	function openCreate(event: MouseEvent) {
		if (disabled || !openFormDrawer || !target || targets.find((item) => item.slug === target)?.canCreate !== true) return;
		const targetSlug = target;
		openFormDrawer({
			...(ownerCollection ? { ownerCollection } : {}),
			...(ownerGlobal ? { ownerGlobal } : {}),
			...(id === undefined ? {} : { ownerId: String(id) }),
			ownerMode: mode,
			fieldPath: path,
			fieldType: 'relationship',
			targetCollection: targetSlug,
			action: 'create',
			data,
			siblingData: sibling,
			returnFocus: event.currentTarget as HTMLElement,
			callbacks: {
				onCreated: (doc) => {
					const docId = idFrom(doc.id);
					if (!docId) return;
					const ref = { relationTo: targetSlug, id: docId };
					rememberDoc(ref, doc);
					invalidateOptions();
					emitRefs(hasMany ? [...selected, ref] : [ref]);
				},
			},
		});
	}

	async function loadOptions(request: { includeDocs: boolean; relationTo?: string; search?: string }): Promise<OptionsResponse> {
		// `selected`, `data` y `sibling` se leen sin tracking: cambian con cada
		// oninput y no deben provocar refetches (ni el parpadeo de loading).
		const requestSelected = untrack(() => selected.map(({ relationTo, id: refId }) => ({ relationTo, id: refId })));
		const body = untrack(() => JSON.stringify({
			...(ownerCollection ? { ownerCollection } : {}),
			...(ownerGlobal ? { ownerGlobal } : {}),
			fieldPath: path,
			data,
			siblingData: sibling,
			operation: mode === 'create' ? 'create' : 'update',
			...(id === undefined ? {} : { id }),
			...(request.relationTo ? { relationTo: request.relationTo } : {}),
			includeDocs: request.includeDocs,
			...(request.search ? { search: request.search } : {}),
			selected: requestSelected,
		}));

		const response = await fetch('/api/admin/relationship-field/options', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body,
		});
		const payload = await response.json() as OptionsResponse & {
			message?: string;
			error?: string;
			errors?: Array<{ message?: string }>;
		};
		const firstError = payload.errors?.find((item) => typeof item.message === 'string')?.message;
		if (!response.ok) throw new Error(payload.message ?? payload.error ?? firstError ?? 'No se pudieron cargar las opciones.');

		targets = payload.targets ?? [];
		const nextHydrated = { ...hydratedDocs };
		const nextEditable = { ...selectedDocsEditable };
		for (const item of payload.selectedDocs ?? []) {
			const docId = idFrom(item.doc?.id);
			if (docId) {
				nextHydrated[`${item.relationTo}:${docId}`] = item.doc;
				nextEditable[`${item.relationTo}:${docId}`] = item.canEdit === true;
			}
		}
		hydratedDocs = nextHydrated;
		selectedDocsEditable = nextEditable;
		return payload;
	}

	// Edit forms can intentionally request `depth: 0` (or set `maxDepth: 0`).
	// Hydrate only the selected labels for display; keep the draft as IDs.
	$effect(() => {
		const attemptedSnapshot = untrack(() => hydrationAttempted);
		const loadingSnapshot = untrack(() => hydratingRefs);
		// Solo se hidrata lo que falta: refs sin título. Una ref marcada desde el
		// dropdown ya tiene título (está en `docs`) y canEdit es optimista, así que
		// marcar/desmarcar no dispara ninguna llamada extra.
		const unresolved = selected.filter((ref) =>
			!docTitle(selectedDoc(ref), '', ref.relationTo).trim() && !attemptedSnapshot[refKey(ref)],
		);
		if (unresolved.length === 0) return;

		const controller = new AbortController();
		const keys = unresolved.map(refKey);
		const attempted = { ...attemptedSnapshot };
		const loadingRefs = { ...loadingSnapshot };
		for (const key of keys) {
			attempted[key] = true;
			loadingRefs[key] = true;
		}
		hydrationAttempted = attempted;
		hydratingRefs = loadingRefs;

		const clearLoading = () => {
			const next = { ...hydratingRefs };
			for (const key of keys) delete next[key];
			hydratingRefs = next;
		};
		const body = untrack(() => JSON.stringify({
			...(ownerCollection ? { ownerCollection } : {}),
			...(ownerGlobal ? { ownerGlobal } : {}),
			fieldPath: path,
			data,
			siblingData: sibling,
			operation: mode === 'create' ? 'create' : 'update',
			...(id === undefined ? {} : { id }),
			selected: unresolved,
		}));

		fetch('/api/admin/relationship-field/options', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			signal: controller.signal,
			body,
		})
			.then(async (response) => {
				const payload = await response.json() as OptionsResponse;
				if (!response.ok || controller.signal.aborted) return;
				const next = { ...hydratedDocs };
				const nextEditable = { ...selectedDocsEditable };
				for (const item of payload.selectedDocs ?? []) {
					const docId = idFrom(item.doc?.id);
					if (docId) {
						next[`${item.relationTo}:${docId}`] = item.doc;
						nextEditable[`${item.relationTo}:${docId}`] = item.canEdit === true;
					}
				}
				hydratedDocs = next;
				selectedDocsEditable = nextEditable;
			})
			.catch(() => {
				// A missing/denied selection remains represented by its ID below.
			})
			.finally(clearLoading);

		return () => {
			controller.abort();
			clearLoading();
		};
	});

	// Opciones del dropdown con cache por target/búsqueda: reabrir no refetchea,
	// y si el cache cadeca se revalida en silencio (sin flash de loading).
	$effect(() => {
		if (!dropdownOpen) {
			// Cerrado solo se piden los targets una vez (labels y permiso de crear).
			if (targetsRequested) return;
			targetsRequested = true;
			void loadOptions({ includeDocs: false }).catch(() => {
				targetsRequested = false;
			});
			return;
		}
		const requestTarget = target;
		const requestSearch = search;
		const cacheKey = `${requestTarget}\u0000${requestSearch}\u0000${cacheVersion}`;
		const cached = optionsCache[cacheKey];
		if (cached) {
			docs = cached.docs;
			treeLevels = cached.treeLevels;
			if (Date.now() - cached.fetchedAt < REVALIDATE_AFTER_MS) return;
		} else {
			loading = true;
		}
		void loadOptions({ includeDocs: true, relationTo: requestTarget, search: requestSearch })
			.then((payload) => {
				optionsCache = {
					...optionsCache,
					[cacheKey]: { docs: payload.docs ?? [], treeLevels: payload.treeLevels ?? {}, fetchedAt: Date.now() },
				};
				docs = payload.docs ?? [];
				treeLevels = payload.treeLevels ?? {};
				error = '';
			})
			.catch((cause: unknown) => {
				error = cause instanceof Error ? cause.message : 'No se pudieron cargar las opciones.';
			})
			.finally(() => {
				loading = false;
			});
	});

	$effect(() => {
		if (typeof document === 'undefined' || !dropdownOpen) return;
		const onPointerDown = (event: PointerEvent) => {
			if (event.target instanceof Node && !controlElement?.contains(event.target)) dropdownOpen = false;
		};
		const onKeydown = (event: KeyboardEvent) => {
			if (event.key === 'Escape') {
				dropdownOpen = false;
				controlElement?.querySelector<HTMLButtonElement>('.rf-caret')?.focus();
			}
		};
		document.addEventListener('pointerdown', onPointerDown);
		window.addEventListener('keydown', onKeydown);
		return () => {
			document.removeEventListener('pointerdown', onPointerDown);
			window.removeEventListener('keydown', onKeydown);
		};
	});
</script>

<div class="rf">
	<div class="rf-selector" class:rf-open={dropdownOpen} class:rf-disabled={disabled} bind:this={controlElement}>
		<div class="rf-control-wrap">
			<!-- svelte-ignore a11y_click_events_have_key_events -->
			<!-- svelte-ignore a11y_no_static_element_interactions -->
			<div class="rf-control" onclick={onControlClick}>
				{#if selected.length > 0}
					<ul
						class="rf-tags"
						aria-label={t('fields.selectedDocuments')}
						use:sortableList={{
							disabled: !hasMany || !sortable || disabled,
							handle: '.rf-tag',
							filter: 'button',
							preventOnFilter: false,
							onEnd: onSortableEnd,
						}}
					>
						{#each selected as ref, index (`${ref.relationTo}:${ref.id}`)}
							{@const title = selectedTitle(ref)}
							{@const collectionLabel = targetLabel(targets.find((item) => item.slug === ref.relationTo)) || ref.relationTo}
							<li
								class="rf-tag"
								class:rf-sortable={hasMany && sortable && !disabled}
								class:disabled={disabled}
								tabindex={hasMany && sortable && !disabled ? 0 : undefined}
								aria-label={title}
								aria-roledescription={hasMany && sortable ? t('fields.dragToReorder') : undefined}
								onkeydown={(event) => onTagKeydown(event, index)}
							>
								{#if hasMany && sortable}
									<span class="rf-sort-handle" aria-hidden="true" title={t('fields.dragToReorder')}>⠿</span>
								{/if}
								<span class="rf-tag-title" title={polymorphic ? `${title} · ${collectionLabel}` : title}>{title}</span>
								<button
									type="button"
									class="rf-icon-button"
									disabled={disabled || !openFormDrawer || !canEdit(ref)}
									aria-label={`${t('fields.editDocument')}: ${title}`}
									title={t('fields.editDocument')}
									onclick={(event) => openEdit(ref, event, index)}
								>
									<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10.8 2.2 13.8 5.2M2.5 13.5l2.7-.5 7.7-7.7a1.4 1.4 0 0 0-2-2l-7.7 7.7-.7 2.5Z"/><path d="M8.5 13.5h5"/></svg>
								</button>
								<button
									type="button"
									class="rf-icon-button rf-remove"
									disabled={disabled}
									aria-label={`${t('fields.removeDocument')}: ${title}`}
									title={t('fields.removeDocument')}
									onclick={() => remove(index)}
								>×</button>
							</li>
						{/each}
					</ul>
				{/if}
				<button
					type="button"
					class="rf-input-trigger"
					disabled={disabled}
					aria-label={t('fields.searchOrSelectRelated')}
					aria-haspopup="listbox"
					aria-expanded={dropdownOpen}
					aria-controls={pickerId}
					onclick={togglePicker}
				>{selected.length === 0 ? t('fields.selectDocument') : ''}</button>
				{#if selected.length > 0}
					<button type="button" class="rf-icon-button rf-clear" disabled={disabled} aria-label={t('general.clear')} title={t('general.clear')} onclick={() => emitRefs([])}>×</button>
				{/if}
				<button
					type="button"
					class="rf-icon-button rf-caret"
					disabled={disabled}
					aria-label={dropdownOpen ? t('fields.closeSelector') : t('fields.openSelector')}
					aria-haspopup="listbox"
					aria-expanded={dropdownOpen}
					aria-controls={pickerId}
					onclick={togglePicker}
				>
					<svg viewBox="0 0 16 16" aria-hidden="true" class:rf-chevron-open={dropdownOpen}><path d="m3.5 6 4.5 4 4.5-4"/></svg>
				</button>
			</div>
		</div>
		{#if target && targets.find((item) => item.slug === target)?.canCreate}
			<button type="button" class="rf-create" disabled={disabled || !openFormDrawer} onclick={openCreate} aria-label={`${t('fields.createRelatedDocument')}: ${targetLabel(targets.find((item) => item.slug === target)) || target}`} title={t('fields.createRelatedDocument')}>+</button>
		{/if}
		{#if dropdownOpen}
			<div class="rf-dropdown" id={pickerId}>
				{#if polymorphic && targets.length > 1}
					<label class="rf-target-label">{t('fields.collection')}
						<select class="rf-target" bind:value={activeTarget}>
							{#each targets as item (item.slug)}<option value={item.slug}>{targetLabel(item)}</option>{/each}
						</select>
					</label>
				{/if}
				<label class="rf-search-label">
					<span class="sr-only">{t('fields.searchDocuments')}</span>
					<input bind:this={searchElement} type="search" bind:value={search} placeholder={t('general.search')} />
				</label>
				{#if error}
					<p class="rf-error" role="alert">{error}</p>
				{:else if loading && docs.length === 0}
					<p class="rf-muted">{t('fields.loading')}</p>
				{:else if availableDocs.length === 0}
					<p class="rf-muted">{docs.length > 0 ? t('fields.noMoreDocuments') : t('fields.noDocumentsFound')}</p>
				{:else}
					<ul class="rf-options" role="listbox" aria-label={t('fields.availableDocuments')}>
						{#each availableDocs as doc (String(doc.id))}
							<li role="presentation">
								<button
									type="button"
									role="option"
									aria-selected={optionSelected(doc)}
									class:rf-option-selected={optionSelected(doc)}
									onclick={() => selectDoc(doc)}
								>
									<span class="rf-option-indent" aria-hidden="true">{optionIndent(doc)}</span>
									<span class="rf-option-checkbox" class:checked={optionSelected(doc)} aria-hidden="true">{optionSelected(doc) ? '✓' : ''}</span>
									<span class="rf-option-title">{optionTitle(doc)}</span>
									{#if polymorphic}<small>{targetLabel(targets.find((item) => item.slug === target)) || target}</small>{/if}
								</button>
							</li>
						{/each}
					</ul>
				{/if}
			</div>
		{/if}
	</div>
	{#if error && !dropdownOpen}<p class="rf-error" role="alert">{error}</p>{/if}
	<span class="sr-only" aria-live="polite">{reorderAnnouncement}</span>
</div>

<style>
	.rf { display: grid; gap: 6px; min-width: 0; }
	.rf-selector {
		position: relative; display: flex; align-items: stretch; min-width: 0;
		border: 1px solid var(--theme-elevation-150); border-radius: 3px; background: var(--theme-input-bg); color: var(--theme-elevation-800);
		box-shadow: 0 2px 2px -1px #0000001a;
		transition: border-color 0.1s cubic-bezier(0, 0.2, 0.2, 1), box-shadow 0.1s cubic-bezier(0, 0.2, 0.2, 1);
	}
	.rf-selector:not(.rf-disabled):hover { border-color: var(--theme-elevation-250); box-shadow: 0 2px 2px -1px #0003; }
	.rf-selector:focus-within, .rf-selector.rf-open { border-color: var(--theme-elevation-400); }
	.rf-selector.rf-disabled { background: var(--theme-elevation-50); opacity: 0.6; cursor: not-allowed; }
	.rf-control-wrap { flex: 1; min-width: 0; }
	.rf-control { display: flex; align-items: center; box-sizing: border-box; min-height: 40px; width: 100%; padding: 3px 4px 3px 6px; }
	.rf-tags { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; min-width: 0; margin: 0; padding: 0; list-style: none; }
	.rf-tag { display: inline-flex; align-items: center; gap: 2px; max-width: 100%; min-width: 0; padding: 2px 2px 2px 8px; border-radius: 3px; background: var(--theme-elevation-100); color: var(--theme-elevation-800); font-size: 12px; line-height: 20px; }
	.rf-tag.rf-sortable { cursor: grab; }
	.rf-sort-handle { color: var(--theme-elevation-450); cursor: grab; touch-action: none; }
	.rf-tag.disabled { opacity: 0.45; cursor: not-allowed; }
	.rf-tag:focus-visible { outline: 2px solid var(--theme-elevation-400); outline-offset: 1px; }
	.rf-tag-title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.rf-input-trigger { flex: 1 0 2.5rem; min-width: 2.5rem; height: 32px; padding: 0 6px; border: 0; background: transparent; color: var(--theme-elevation-450); text-align: left; font: inherit; font-size: 13px; cursor: pointer; }
	.rf-input-trigger:focus-visible { outline: none; }
	.rf-input-trigger:disabled { cursor: not-allowed; }
	.rf-icon-button { display: inline-flex; flex: 0 0 auto; align-items: center; justify-content: center; box-sizing: border-box; width: 24px; height: 24px; padding: 0; border: 0; border-radius: 3px; background: transparent; color: var(--theme-elevation-450); cursor: pointer; }
	.rf-icon-button:hover { background: var(--theme-elevation-150); color: var(--theme-elevation-800); }
	.rf-icon-button:focus-visible { outline: 2px solid var(--theme-elevation-400); outline-offset: 1px; }
	.rf-icon-button:disabled { opacity: 0.4; cursor: not-allowed; }
	.rf-icon-button svg { width: 14px; height: 14px; fill: none; stroke: currentColor; stroke-linecap: round; stroke-linejoin: round; stroke-width: 1.5; }
	.rf-remove { font-size: 14px; line-height: 1; }
	.rf-clear { border-left: 1px solid var(--theme-elevation-100); border-radius: 0; }
	.rf-caret svg { transition: transform 120ms ease; }
	.rf-caret svg.rf-chevron-open { transform: rotate(180deg); }
	.rf-create {
		display: inline-flex; flex: 0 0 auto; align-items: center; justify-content: center; box-sizing: border-box;
		width: 40px; border: 0; border-left: 1px solid var(--theme-elevation-100); border-radius: 0 3px 3px 0; background: transparent;
		color: var(--theme-elevation-800); font-size: 18px; cursor: pointer;
	}
	.rf-create:not(:disabled):hover { background: var(--theme-elevation-100); color: var(--theme-elevation-1000); }
	.rf-create:focus-visible { outline: none; }
	.rf-create:disabled { opacity: 0.4; cursor: not-allowed; }
	.rf-dropdown {
		position: absolute; z-index: 50; top: calc(100% + 4px); left: 0; right: 0; display: grid; gap: 6px;
		box-sizing: border-box; max-height: min(20rem, 60vh); overflow: auto; padding: 6px;
		border: 1px solid var(--theme-elevation-150); border-radius: 3px; background: var(--theme-elevation-0); color: var(--theme-elevation-800);
		box-shadow: 0 12px 32px -8px rgb(0 0 0 / 20%);
	}
	.rf-target-label { display: grid; gap: 4px; padding: 0 2px; color: var(--theme-elevation-450); font-size: 12px; }
	.rf-target, .rf-search-label input {
		box-sizing: border-box; width: 100%; height: 32px; padding: 0 10px; border: 1px solid var(--theme-elevation-150);
		border-radius: 3px; background: var(--theme-input-bg); color: var(--theme-elevation-800); font: inherit; font-size: 13px;
		transition: border-color 0.1s cubic-bezier(0, 0.2, 0.2, 1);
	}
	.rf-target:focus, .rf-search-label input:focus { border-color: var(--theme-elevation-400); outline: none; }
	.rf-options { display: grid; gap: 2px; margin: 0; padding: 0; list-style: none; }
	.rf-options button {
		display: flex; align-items: center; gap: 6px; width: 100%; padding: 7px 8px; border: 0; border-radius: 3px;
		background: transparent; color: var(--theme-elevation-800); text-align: left; font: inherit; font-size: 13px; cursor: pointer;
	}
	.rf-options button:hover, .rf-options button:focus-visible { background: var(--theme-elevation-100); outline: 0; }
	.rf-option-indent { flex: 0 0 auto; white-space: pre; color: var(--theme-elevation-450); user-select: none; }
	.rf-option-checkbox {
		display: inline-grid; flex: 0 0 auto; place-items: center; width: 14px; height: 14px;
		border: 1px solid var(--theme-elevation-250); border-radius: 3px; color: var(--theme-elevation-0); font-size: 10px; line-height: 1;
	}
	.rf-option-checkbox.checked { border-color: var(--theme-elevation-800); background: var(--theme-elevation-800); }
	.rf-option-title { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.rf-options small { color: var(--theme-elevation-450); font-size: 12px; }
	.rf-options button.rf-option-selected { color: var(--theme-elevation-800); }
	.rf-error { margin: 0; color: var(--theme-error-600); font-size: 13px; }
	.rf-muted { margin: 0; padding: 8px; color: var(--theme-elevation-450); font-size: 13px; }
	.sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }
	@media (prefers-reduced-motion: reduce) { .rf-caret svg { transition: none; } }
</style>
