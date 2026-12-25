<script lang="ts">
	import { getContext, tick, untrack } from 'svelte';
	import { sortableIndexes, sortableList, type SortableEvent } from '@flexicms/core/admin/sortable';
	import { TREE_LEVEL_MARKER, type TreePathSegment } from '@flexicms/core/admin/collection-tree';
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
		/** Targets y permiso de crear resueltos en SSR (evita el salto al hidratar). */
		initialTargets?: Target[];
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
		initialTargets = undefined,
		oninput,
	}: Props = $props();

	function targetLabel(target: Target | undefined): string {
		return resolveConfiguredLabel(target?.labels?.singular ?? target?.label, translation.i18n.language, translation.i18n.fallbackLanguage, target?.slug ?? '');
	}

	let targets = $state<Target[]>(initialTargets ?? []);
	let targetsRequested = $state(initialTargets !== undefined);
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

	// agent-flows R4.3/R4.4: al cambiar la revisión de referencias se limpian
	// caches y se recargan targets/opciones/etiquetas sin tocar el draft.
	const getReferencesRevision = getContext<(() => number) | undefined>(
		'flexicms:referencesRevision',
	);
	let lastReferencesRevision = untrack(() => getReferencesRevision?.() ?? 0);
	$effect(() => {
		const revision = getReferencesRevision?.() ?? 0;
		if (revision === lastReferencesRevision) return;
		lastReferencesRevision = revision;
		optionsCache = {};
		docs = [];
		treeLevels = {};
		hydratedDocs = {};
		hydrationAttempted = {};
		hydratingRefs = {};
		selectedDocsEditable = {};
		targetsRequested = false;
		cacheVersion += 1;
	});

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
	const canCreate = $derived(Boolean(target && targets.find((item) => item.slug === target)?.canCreate));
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
		rememberDoc(ref, doc);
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

	/** Ruta jerárquica devuelta por el servidor (raíz → documento actual). */
	function docTreePath(doc: Record<string, unknown> | undefined): TreePathSegment[] {
		const raw = doc?.__flexicmsTreePath;
		if (!Array.isArray(raw)) return [];
		return raw.flatMap((segment): TreePathSegment[] => {
			if (!segment || typeof segment !== 'object') return [];
			const item = segment as Record<string, unknown>;
			return typeof item.id === 'string' && typeof item.label === 'string' && item.id && item.label
				? [{ id: item.id, label: item.label }]
				: [];
		});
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

	function selectedPath(ref: RelationshipRef): TreePathSegment[] {
		return docTreePath(selectedDoc(ref));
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
		const key = refKey({ ...ref, id: docId });
		const previous = hydratedDocs[key];
		const enriched = { ...doc };
		if (enriched.__flexicmsTreePath === undefined && previous?.__flexicmsTreePath !== undefined) {
			enriched.__flexicmsTreePath = previous.__flexicmsTreePath;
		}
		if (typeof field.relationTitleFields?.[ref.relationTo] === 'string') {
			const title = enriched[field.relationTitleFields[ref.relationTo]];
			if (typeof title === 'string' || typeof title === 'number') enriched.__flexicmsTitle = String(title);
		}
		hydratedDocs = { ...hydratedDocs, [key]: enriched };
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
	<div class="rf-selector" class:rf-open={dropdownOpen} class:rf-disabled={disabled} class:rf-has-create={canCreate} bind:this={controlElement}>
		<div class="rf-control-wrap">
			<!-- svelte-ignore a11y_click_events_have_key_events -->
			<!-- svelte-ignore a11y_no_static_element_interactions -->
			<div class="rf-control" onclick={onControlClick}>
				<div class="rf-values">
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
								{@const path = selectedPath(ref)}
								{@const fullTitle = path.length > 1 ? path.map((segment) => segment.label).join(' → ') : title}
								{@const collectionLabel = targetLabel(targets.find((item) => item.slug === ref.relationTo)) || ref.relationTo}
								<li
									class="rf-tag"
									class:rf-sortable={hasMany && sortable && !disabled}
									class:disabled={disabled}
									tabindex={hasMany && sortable && !disabled ? 0 : undefined}
									aria-label={fullTitle}
									aria-roledescription={hasMany && sortable ? t('fields.dragToReorder') : undefined}
									onkeydown={(event) => onTagKeydown(event, index)}
								>
									<span class="rf-tag-title" title={polymorphic ? `${fullTitle} · ${collectionLabel}` : fullTitle}>
										{#if path.length > 1}
											<span class="rf-tag-ancestors">{path.slice(0, -1).map((segment) => segment.label).join(' → ')} →</span>
											<span class="rf-tag-leaf">{path[path.length - 1].label}</span>
										{:else}
											<span class="rf-tag-leaf">{title}</span>
										{/if}
									</span>
									<button
										type="button"
										class="rf-icon-button rf-edit"
										disabled={disabled || !openFormDrawer || !canEdit(ref)}
										aria-label={`${t('fields.editDocument')}: ${fullTitle}`}
										title={t('fields.editDocument')}
										onclick={(event) => openEdit(ref, event, index)}
									>
										<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M9.68531 4.62938H5.2634C4.92833 4.62938 4.60698 4.76248 4.37004 4.99942C4.13311 5.23635 4 5.5577 4 5.89278V14.7366C4 15.0717 4.13311 15.393 4.37004 15.63C4.60698 15.8669 4.92833 16 5.2634 16H14.1072C14.4423 16 14.7636 15.8669 15.0006 15.63C15.2375 15.393 15.3706 15.0717 15.3706 14.7366V10.3147M13.7124 4.39249C13.9637 4.14118 14.3046 4 14.66 4C15.0154 4 15.3562 4.14118 15.6075 4.39249C15.8588 4.6438 16 4.98464 16 5.34004C16 5.69544 15.8588 6.03629 15.6075 6.28759L9.91399 11.9817C9.76399 12.1316 9.57868 12.2413 9.37515 12.3008L7.56027 12.8314C7.50591 12.8472 7.44829 12.8482 7.39344 12.8341C7.33859 12.8201 7.28853 12.7915 7.24849 12.7515C7.20845 12.7115 7.17991 12.6614 7.16586 12.6066C7.15181 12.5517 7.15276 12.4941 7.16861 12.4397L7.69924 10.6249C7.75896 10.4215 7.86888 10.2364 8.01888 10.0866L13.7124 4.39249Z" fill="none" stroke="currentColor" stroke-width="1" stroke-linecap="square"></path></svg>
									</button>
									<button
										type="button"
										class="rf-icon-button rf-remove"
										disabled={disabled}
										aria-label={`${t('fields.removeDocument')}: ${fullTitle}`}
										title={t('fields.removeDocument')}
										onclick={() => remove(index)}
									>
										<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M14 6L6 14M6 6L14 14" fill="none" stroke="currentColor" stroke-width="1" stroke-linecap="square"></path></svg>
									</button>
								</li>
							{/each}
						</ul>
					{:else}
						<button
							type="button"
							class="rf-placeholder"
							disabled={disabled}
							aria-label={t('fields.searchOrSelectRelated')}
							aria-haspopup="listbox"
							aria-expanded={dropdownOpen}
							aria-controls={pickerId}
							onclick={togglePicker}
						>{t('fields.selectDocument')}</button>
					{/if}
				</div>
				<div class="rf-indicators">
					{#if selected.length > 0}
						<button
							type="button"
							class="rf-icon-button rf-clear"
							disabled={disabled}
							aria-label={t('general.clear')}
							title={t('general.clear')}
							onclick={() => emitRefs([])}
						>
							<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M14 6L6 14M6 6L14 14" fill="none" stroke="currentColor" stroke-width="1" stroke-linecap="square"></path></svg>
						</button>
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
						<svg viewBox="0 0 20 20" aria-hidden="true" class:rf-chevron-open={dropdownOpen}><path d="M14 8L10 12L6 8" fill="none" stroke="currentColor" stroke-width="1" stroke-linecap="square"></path></svg>
					</button>
				</div>
			</div>
			{#if dropdownOpen}
				<div class="rf-dropdown" id={pickerId}>
					<div class="rf-dropdown-header">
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
					</div>
					{#if error}
						<p class="rf-error rf-dropdown-message" role="alert">{error}</p>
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
										{#if optionIndent(doc)}
											<span class="rf-option-indent" aria-hidden="true">{optionIndent(doc)}</span>
										{/if}
										<span class="rf-option-checkbox" class:checked={optionSelected(doc)} aria-hidden="true">
											<svg viewBox="0 0 20 20"><path d="M15.3333 6.00001L8.00001 13.3333L4.66667 10"></path></svg>
										</span>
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
		{#if canCreate}
			<button
				type="button"
				class="rf-create"
				disabled={disabled || !openFormDrawer}
				onclick={openCreate}
				aria-label={`${t('fields.createRelatedDocument')}: ${targetLabel(targets.find((item) => item.slug === target)) || target}`}
				title={t('fields.createRelatedDocument')}
			>
				<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5.3333 10h9.3334M10 5.3333v9.3334"></path></svg>
			</button>
		{/if}
	</div>
	{#if error && !dropdownOpen}<p class="rf-error" role="alert">{error}</p>{/if}
	<span class="sr-only" aria-live="polite">{reorderAnnouncement}</span>
</div>

<style>
	.rf { display: grid; gap: 6px; min-width: 0; }
	.rf-selector { position: relative; display: flex; align-items: stretch; min-width: 0; }
	.rf-selector.rf-disabled { cursor: not-allowed; }
	.rf-control-wrap { position: relative; flex: 1 1 auto; min-width: 0; }
	.rf-control {
		display: flex; align-items: center; justify-content: space-between; box-sizing: border-box;
		width: 100%; min-height: 38px; padding: 7px 12px;
		border: 1px solid var(--theme-elevation-150); border-radius: 3px;
		background: var(--theme-input-bg); color: var(--theme-elevation-800);
		font-size: 13px; line-height: 20px;
		box-shadow: 0 2px 2px -1px rgba(0, 0, 0, 0.1);
		cursor: pointer;
		transition-property: border, box-shadow, background-color;
		transition-duration: 0.1s, 0.1s, 0.5s;
		transition-timing-function: cubic-bezier(0, 0.2, 0.2, 1);
	}
	.rf-selector.rf-has-create .rf-control { border-top-right-radius: 0; border-bottom-right-radius: 0; }
	.rf-selector:not(.rf-disabled) .rf-control:hover { border-color: var(--theme-elevation-250); box-shadow: 0 2px 2px -1px #0003; }
	.rf-selector.rf-open .rf-control,
	.rf-selector .rf-control:focus-within { border-color: var(--theme-elevation-400); }
	.rf-selector.rf-disabled .rf-control { background: var(--theme-elevation-50); opacity: 0.6; cursor: not-allowed; }
	.rf-values { display: flex; flex: 1 1 auto; flex-wrap: wrap; align-items: center; gap: 2px; min-width: 0; margin-left: -4px; }
	.rf-tags { display: flex; flex: 1 1 auto; flex-wrap: wrap; align-items: center; gap: 2px; min-width: 0; margin: 0; padding: 0; list-style: none; }
	.rf-tag {
		display: inline-flex; align-items: center; box-sizing: border-box;
		max-width: 100%; min-width: 0; height: 24px; margin: 0; padding: 0;
		border: 1px solid var(--theme-elevation-150); border-radius: 3px;
		background: var(--theme-input-bg); color: var(--theme-elevation-800);
		font-size: 12px; line-height: 22px;
		transition: border-color 0.2s cubic-bezier(0.2, 0, 0, 1);
	}
	.rf-tag.rf-sortable { cursor: grab; }
	.rf-tag:not(.disabled):hover { border-color: var(--theme-elevation-250); }
	.rf-tag.disabled { opacity: 0.45; cursor: not-allowed; }
	.rf-tag:focus-visible { outline: 2px solid var(--theme-elevation-400); outline-offset: 1px; }
	.rf-tag-title { display: flex; align-items: center; gap: 4px; min-width: 0; padding-left: 8px; overflow: hidden; white-space: nowrap; }
	.rf-tag-ancestors { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--theme-elevation-450); }
	.rf-tag-leaf { flex: 0 0 auto; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--theme-elevation-800); }
	.rf-placeholder {
		display: block; width: 100%; height: 20px; margin: 0; padding: 0; border: 0;
		background: transparent; color: var(--theme-elevation-400); text-align: left;
		font: inherit; font-size: 13px; line-height: 20px; cursor: pointer;
	}
	.rf-placeholder:focus-visible { outline: none; }
	.rf-placeholder:disabled { cursor: not-allowed; }
	.rf-indicators { display: flex; flex: 0 0 auto; align-items: center; align-self: center; }
	.rf-icon-button {
		display: inline-flex; flex: 0 0 auto; align-items: center; justify-content: center; box-sizing: border-box;
		width: 20px; height: 20px; margin: 0; padding: 0; border: 0; border-radius: 3px;
		background: transparent; color: var(--theme-elevation-800); cursor: pointer;
	}
	.rf-icon-button:hover:not(:disabled) { color: var(--theme-elevation-1000); }
	.rf-icon-button:focus-visible { outline: 2px solid var(--theme-elevation-400); outline-offset: 1px; }
	.rf-icon-button:disabled { opacity: 0.4; cursor: not-allowed; }
	.rf-icon-button svg { width: 20px; height: 20px; fill: none; stroke: currentColor; stroke-width: 1; stroke-linecap: square; stroke-linejoin: miter; }
	.rf-tag .rf-icon-button { width: 20px; height: 22px; border-radius: 0; }
	.rf-tag .rf-icon-button:hover:not(:disabled) { background: var(--theme-elevation-150); }
	.rf-tag .rf-edit { margin-left: 8px; color: var(--theme-elevation-1000); }
	.rf-tag .rf-edit svg { box-sizing: border-box; padding: 2px; }
	.rf-tag .rf-remove { margin-left: 0; }
	.rf-tag .rf-remove:hover:not(:disabled) { color: var(--theme-elevation-800); }
	.rf-caret svg { transition: transform 120ms ease; }
	.rf-caret svg.rf-chevron-open { transform: rotate(180deg); }
	.rf-create {
		display: inline-flex; flex: 0 0 41px; align-items: center; justify-content: center; box-sizing: border-box;
		align-self: stretch; width: 41px; margin: 0 0 0 -1px; padding: 0;
		border: 1px solid var(--theme-elevation-150); border-radius: 0 3px 3px 0;
		background: var(--theme-input-bg); color: var(--theme-elevation-800);
		box-shadow: 0 2px 2px -1px rgba(0, 0, 0, 0.1); cursor: pointer;
		transition-property: border, box-shadow, background-color;
		transition-duration: 0.1s, 0.1s, 0.5s;
		transition-timing-function: cubic-bezier(0, 0.2, 0.2, 1);
	}
	.rf-create:not(:disabled):hover { background: var(--theme-elevation-100); color: var(--theme-elevation-1000); }
	.rf-create:focus-visible { outline: none; border-color: var(--theme-elevation-400); }
	.rf-create:disabled { opacity: 0.4; cursor: not-allowed; }
	.rf-create svg { width: 20px; height: 20px; fill: none; stroke: currentColor; stroke-width: 1; stroke-linecap: square; }
	.rf-dropdown {
		position: absolute; z-index: 60; top: 100%; right: 0; left: 0;
		max-height: 300px; overflow: auto; margin: 0; padding: 0;
		border: 0; border-radius: 0; background: var(--theme-input-bg); color: var(--theme-elevation-800);
		box-shadow: 0 -2px 16px -2px rgba(0, 0, 0, 0.2);
	}
	.rf-dropdown-header { display: grid; gap: 6px; padding: 8px 12px; }
	.rf-target-label { display: grid; gap: 4px; color: var(--theme-elevation-450); font-size: 12px; }
	.rf-target, .rf-search-label input {
		box-sizing: border-box; width: 100%; height: 32px; padding: 0 10px;
		border: 1px solid var(--theme-elevation-150); border-radius: 3px;
		background: var(--theme-input-bg); color: var(--theme-elevation-800);
		font: inherit; font-size: 13px; line-height: 20px;
		transition: border-color 0.1s cubic-bezier(0, 0.2, 0.2, 1);
	}
	.rf-target:focus, .rf-search-label input:focus { border-color: var(--theme-elevation-400); outline: none; }
	.rf-search-label input::placeholder { color: var(--theme-elevation-400); }
	.rf-options { display: block; margin: 0; padding: 0; list-style: none; }
	.rf-options button {
		display: flex; align-items: center; gap: 6px; box-sizing: border-box; width: 100%;
		margin: 0; padding: 7.5px 15px; border: 0; border-radius: 0;
		background: transparent; color: var(--theme-elevation-800);
		text-align: left; font: inherit; font-size: 13px; line-height: 20px; cursor: pointer;
	}
	.rf-options button:hover, .rf-options button:focus-visible { background: var(--theme-elevation-100); outline: 0; }
	.rf-option-indent { flex: 0 0 auto; white-space: pre; color: var(--theme-elevation-450); user-select: none; }
	.rf-option-checkbox {
		display: inline-flex; flex: 0 0 auto; align-items: center; justify-content: center; box-sizing: border-box;
		width: 20px; height: 20px;
		border: 1px solid var(--theme-elevation-150); border-radius: 3px;
		background: var(--theme-input-bg); color: var(--theme-elevation-800);
		box-shadow: 0 2px 2px -1px rgba(0, 0, 0, 0.1);
	}
	.rf-option-checkbox svg { width: 20px; height: 20px; opacity: 0; pointer-events: none; }
	.rf-option-checkbox.checked svg { opacity: 1; }
	.rf-option-checkbox svg path { fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: square; }
	.rf-option-title { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.rf-options small { color: var(--theme-elevation-450); font-size: 12px; }
	.rf-error { margin: 0; color: var(--theme-error-600); font-size: 13px; }
	.rf-dropdown-message, .rf-muted { margin: 0; padding: 10px 15px; font-size: 13px; }
	.rf-muted { color: var(--theme-elevation-450); }
	.sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }
	@media (prefers-reduced-motion: reduce) { .rf-caret svg { transition: none; } }
</style>
