<script lang="ts">
	import { tick, untrack } from 'svelte';
	import { sortableIndexes, sortableList, type SortableEvent } from '@flexicms/core/admin/sortable';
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
	let targetOptionsLoaded = $state(false);
	let docs = $state<Record<string, unknown>[]>([]);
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
	const availableDocs = $derived(docs.filter((doc) => {
		const docId = idFrom(doc.id);
		return docId !== undefined && !isSelected({ relationTo: target, id: docId });
	}));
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
			emitRefs(selected.filter((item) => refKey(item) !== refKey(ref)));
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

	function rememberDoc(ref: RelationshipRef, doc: Record<string, unknown>) {
		const docId = idFrom(doc.id) ?? ref.id;
		const enriched = { ...doc };
		if (typeof field.relationTitleFields?.[ref.relationTo] === 'string') {
			const title = enriched[field.relationTitleFields[ref.relationTo]];
			if (typeof title === 'string' || typeof title === 'number') enriched.__flexicmsTitle = String(title);
		}
		hydratedDocs = { ...hydratedDocs, [refKey({ ...ref, id: docId })]: enriched };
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
				onDeleted: () => remove(index),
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
					emitRefs(hasMany ? [...selected, ref] : [ref]);
				},
			},
		});
	}

	// Edit forms can intentionally request `depth: 0` (or set `maxDepth: 0`).
	// Hydrate only the selected labels for display; keep the draft as IDs.
	$effect(() => {
		const attemptedSnapshot = untrack(() => hydrationAttempted);
		const loadingSnapshot = untrack(() => hydratingRefs);
		const unresolved = selected.filter((ref) =>
			(!docTitle(selectedDoc(ref), '', ref.relationTo).trim() || selectedDocsEditable[refKey(ref)] === undefined)
				&& !attemptedSnapshot[refKey(ref)],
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

	$effect(() => {
		if (!dropdownOpen && targetOptionsLoaded) return;
		const controller = new AbortController();
		const requestTarget = target;
		const requestSearch = search;
		const requestSelected = selected.map(({ relationTo, id: refId }) => ({ relationTo, id: refId }));
		loading = true;
		fetch('/api/admin/relationship-field/options', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			signal: controller.signal,
			body: JSON.stringify({
				...(ownerCollection ? { ownerCollection } : {}),
				...(ownerGlobal ? { ownerGlobal } : {}),
				fieldPath: path,
				data,
				siblingData: sibling,
				operation: mode === 'create' ? 'create' : 'update',
				...(id === undefined ? {} : { id }),
				...(requestTarget ? { relationTo: requestTarget } : {}),
				includeDocs: dropdownOpen,
				...(requestSearch ? { search: requestSearch } : {}),
				selected: requestSelected,
			}),
		})
			.then(async (response) => {
				const payload = await response.json() as OptionsResponse & {
					message?: string;
					error?: string;
					errors?: Array<{ message?: string }>;
				};
				const firstError = payload.errors?.find((item) => typeof item.message === 'string')?.message;
				if (!response.ok) throw new Error(payload.message ?? payload.error ?? firstError ?? 'No se pudieron cargar las opciones.');
				if (controller.signal.aborted) return;
				targets = payload.targets ?? [];
				targetOptionsLoaded = true;
				docs = payload.docs ?? [];
			const nextHydrated: Record<string, Record<string, unknown>> = {};
			const nextEditable: Record<string, boolean> = {};
				for (const item of payload.selectedDocs ?? []) {
					const docId = idFrom(item.doc?.id);
					if (docId) {
						nextHydrated[`${item.relationTo}:${docId}`] = item.doc;
						nextEditable[`${item.relationTo}:${docId}`] = item.canEdit === true;
					}
				}
				hydratedDocs = nextHydrated;
				selectedDocsEditable = nextEditable;
				error = '';
			})
			.catch((cause: unknown) => {
				if (!controller.signal.aborted) error = cause instanceof Error ? cause.message : 'No se pudieron cargar las opciones.';
			})
			.finally(() => {
				if (!controller.signal.aborted) loading = false;
			});
		return () => controller.abort();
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
	<div class="rf-selector" bind:this={controlElement}>
		<div class="rf-control-wrap">
			<div class="rf-control" class:rf-open={dropdownOpen}>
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
					tabindex={-1}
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
					{:else if loading}
						<p class="rf-muted">{t('fields.loading')}</p>
					{:else if availableDocs.length === 0}
						<p class="rf-muted">{docs.length > 0 ? t('fields.noMoreDocuments') : t('fields.noDocumentsFound')}</p>
					{:else}
						<ul class="rf-options" role="listbox" aria-label={t('fields.availableDocuments')}>
							{#each availableDocs as doc (String(doc.id))}
								{@const docId = idFrom(doc.id) ?? ''}
								{@const title = docTitle(doc, docId, target)}
								<li role="presentation">
									<button type="button" role="option" aria-selected="false" onclick={() => selectDoc(doc)}>
										<span>{title}</span>
									{#if polymorphic}<small>{targetLabel(targets.find((item) => item.slug === target)) || target}</small>{/if}
									</button>
								</li>
							{/each}
						</ul>
					{/if}
				</div>
			{/if}
		</div>
		{#if target && targets.find((item) => item.slug === target)?.canCreate}
							<button type="button" class="rf-create" disabled={disabled || !openFormDrawer} onclick={openCreate} aria-label={`${t('fields.createRelatedDocument')}: ${targetLabel(targets.find((item) => item.slug === target)) || target}`} title={t('fields.createRelatedDocument')}>+</button>
		{/if}
	</div>
	{#if error && !dropdownOpen}<p class="rf-error" role="alert">{error}</p>{/if}
	<span class="sr-only" aria-live="polite">{reorderAnnouncement}</span>
</div>

<style>
	.rf { display: grid; gap: var(--admin-space-2); min-width: 0; }
	.rf-selector { display: flex; align-items: stretch; min-width: 0; }
	.rf-control-wrap { position: relative; flex: 1; min-width: 0; }
	.rf-control { display: flex; align-items: center; box-sizing: border-box; min-height: 2.5rem; width: 100%; padding: 0.2rem 0.35rem; border: 1px solid var(--admin-border); border-radius: var(--admin-radius-md, 0.35rem) 0 0 var(--admin-radius-md, 0.35rem); background: var(--admin-bg); color: var(--admin-fg); }
	.rf-control:focus-within, .rf-control.rf-open { border-color: var(--admin-accent); box-shadow: 0 0 0 1px var(--admin-accent); z-index: 1; }
	.rf-tags { display: flex; flex-wrap: wrap; align-items: center; gap: 0.25rem; min-width: 0; margin: 0; padding: 0; list-style: none; }
	.rf-tag { display: inline-flex; align-items: center; gap: 0.15rem; max-width: 100%; min-width: 0; padding: 0.1rem 0.2rem 0.1rem 0.45rem; border: 1px solid var(--admin-border); border-radius: 0.25rem; background: var(--admin-bg-subtle, #f3f4f6); color: var(--admin-fg); font-size: 0.8rem;}
	.rf-tag.rf-sortable { cursor: grab; }
	.rf-sort-handle { color: var(--admin-fg-muted); cursor: grab; touch-action: none; }
	.rf-tag.disabled {
	    opacity: 0.45;
        cursor: not-allowed;
	}
	.rf-tag:focus-visible { outline: 2px solid var(--admin-accent); outline-offset: 1px; }
	.rf-tag-title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.rf-muted { color: var(--admin-fg-muted); font-size: 0.85rem; }
	.rf-input-trigger { flex: 1 0 2rem; min-width: 2rem; height: 2rem; padding: 0 0.35rem; border: 0; border-radius: 0.2rem; background: transparent; color: var(--admin-fg-muted); text-align: left; font: inherit; font-size: 0.85rem; cursor: default; }
	.rf-input-trigger:focus-visible { outline: 2px solid var(--admin-accent); outline-offset: 1px; }
	.rf-input-trigger:disabled { cursor: not-allowed; }
	.rf-icon-button, .rf-create { display: inline-flex; flex: 0 0 auto; align-items: center; justify-content: center; box-sizing: border-box; width: 1.65rem; height: 1.65rem; padding: 0; border: 0; border-radius: 0.2rem; background: transparent; color: var(--admin-fg-muted); text-decoration: none; cursor: pointer; }
	.rf-icon-button:hover, .rf-create:hover { background: var(--admin-bg-subtle, #e5e7eb); color: var(--admin-fg); }
	.rf-icon-button:focus-visible, .rf-create:focus-visible { outline: 2px solid var(--admin-accent); outline-offset: 1px; }
	.rf-icon-button:disabled { opacity: 0.45; cursor: not-allowed; }
	.rf-icon-button svg { width: 0.9rem; height: 0.9rem; fill: none; stroke: currentColor; stroke-linecap: round; stroke-linejoin: round; stroke-width: 1.5; }
	.rf-remove { font-size: 1rem; line-height: 1; }
	.rf-clear { border-left: 1px solid var(--admin-border); border-radius: 0; }
	.rf-caret { border-radius: 0; }
	.rf-caret svg { transition: transform 120ms ease; }
	.rf-caret svg.rf-chevron-open { transform: rotate(180deg); }
	.rf-create { width: 2.5rem; height: auto; border: 1px solid var(--admin-border); border-left: 0; border-radius: 0 var(--admin-radius-md, 0.35rem) var(--admin-radius-md, 0.35rem) 0; background: var(--admin-bg); color: var(--admin-fg); font-size: 1.2rem; }
	.rf-dropdown { position: absolute; z-index: 50; top: calc(100% + 0.2rem); left: 0; right: 0; display: grid; gap: 0.4rem; box-sizing: border-box; max-height: min(22rem, 60vh); overflow: auto; padding: 0.35rem; border: 1px solid var(--admin-border); border-radius: var(--admin-radius-md, 0.35rem); background: var(--admin-bg); color: var(--admin-fg); box-shadow: 0 0.5rem 1.5rem rgb(0 0 0 / 14%); }
	.rf-target-label { display: grid; gap: 0.2rem; padding: 0.25rem; color: var(--admin-fg-muted); font-size: 0.75rem; }
	.rf-target, .rf-search-label input { box-sizing: border-box; width: 100%; min-height: 2.1rem; padding: 0.35rem 0.5rem; border: 1px solid var(--admin-border); border-radius: var(--admin-radius-md, 0.3rem); background: var(--admin-bg); color: var(--admin-fg); font: inherit; }
	.rf-options { display: grid; gap: 0.1rem; margin: 0; padding: 0; list-style: none; }
	.rf-options button { display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; width: 100%; padding: 0.55rem 0.6rem; border: 0; border-radius: 0.2rem; background: transparent; color: var(--admin-fg); text-align: left; font: inherit; cursor: pointer; }
	.rf-options button:hover, .rf-options button:focus-visible { background: var(--admin-bg-subtle, #e5e7eb); outline: 0; }
	.rf-options small { color: var(--admin-fg-muted); font-size: 0.75rem; }
	.rf-error { margin: 0; color: var(--admin-danger, #cf222e); font-size: 0.875rem; }
	.rf-muted { margin: 0; padding: 0.55rem 0.6rem; }
	.sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }
	@media (prefers-reduced-motion: reduce) { .rf-caret svg { transition: none; } }
</style>
