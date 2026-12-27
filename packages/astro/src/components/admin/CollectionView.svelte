<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { getTranslation, provideTranslation } from '../../svelte-i18n.svelte';
	import type { AdminI18nClientConfig } from '../../i18n';
	import { Toaster, toast } from 'svelte-sonner';
	import ColumnsPanel from './ColumnsPanel.svelte';
	import ConfirmModal from './ConfirmModal.svelte';
	import PerPageSelect from './PerPageSelect.svelte';
	import MoreActionsMenu from './MoreActionsMenu.svelte';
	import { registerCollectionListBridge } from '../../lib/admin-list-bridge';
	import { collectionViewKey, columnsKey, type CollectionViewMode } from '@flexicms/core/preferences';
	import { formatCollectionCellValue } from '@flexicms/core/admin/collection-cell';
	import { formatTreeCell } from '@flexicms/core/admin/collection-tree';
	import { sortableList, type SortableEvent } from '@flexicms/core/admin/sortable';
	import { DEFAULT_LIMIT, PER_PAGE_OPTIONS } from '@flexicms/core/pagination';
	import type { CollectionLabels, ConfiguredLabel, FieldType } from '@flexicms/core/flexi/types';
	import { resolveCollectionLabels, resolveConfiguredLabel } from '@flexicms/core/flexi/labels';
	import { importMap } from '@flexicms/import-map';

	interface FieldMeta {
		name: string;
		label: ConfiguredLabel;
		type: FieldType;
		relationTo?: string | string[];
		hasMany?: boolean;
		/** Componente custom de celda resuelto desde `admin.components.Cell` (field-components R8). */
		components?: { Cell?: string };
	}

	interface ColumnDef {
		name: string;
		label: ConfiguredLabel;
		visible: boolean;
	}

	interface ColumnPrefs {
		visible: string[];
	}

	interface SortKey {
		field: string;
		direction: 'asc' | 'desc';
	}

	interface CollectionFetchResult {
		docs?: Record<string, unknown>[];
		totalDocs?: number;
		totalPages?: number;
		hasPrevPage?: boolean;
		hasNextPage?: boolean;
	}

	let {
		i18n,
		slug,
		labels,
		description,
		uploadEnabled = false,
		draftsEnabled = false,
		uploadThumbnailSize,
		fields = [],
		defaultColumns = [],
		relatedUseAsTitle = {},
		initialDocs = [],
		initialTotalDocs = 0,
		initialTotalPages = 1,
		initialHasPrevPage = false,
		initialHasNextPage = false,
		initialPage = 1,
		initialLimit = DEFAULT_LIMIT,
		defaultLimit = DEFAULT_LIMIT,
		paginationLimits = PER_PAGE_OPTIONS,
		initialSearch = '',
		initialNotFound = '',
		initialSort = [],
		initialColumns = null,
		initialView = 'list',
		canCreate = true,
		canTrash = true,
		canDeletePermanently = true,
		orderable = false,
		manualOrderActive = false,
		manualOrderAvailable = undefined,
		treeField = undefined,
		treeActive = false,
		treeLevels = {},
		trashEnabled = false,
		trashView = false,
		currentUserId = '',
		picker = false,
		pickerMultiple = false,
		pickedIds = [],
		fetchDocs = undefined,
		autoLoad = false,
		manageUrl = true,
		onpick = undefined,
		onunpick = undefined,
		onpickmany = undefined,
		onunpickmany = undefined,
		oncreate = undefined,
		onclose = undefined,
	}: {
		slug: string;
		labels?: CollectionLabels;
		description?: ConfiguredLabel;
		uploadEnabled?: boolean;
		draftsEnabled?: boolean;
		uploadThumbnailSize?: string;
		fields: FieldMeta[];
		defaultColumns: string[];
		relatedUseAsTitle?: Record<string, string>;
		initialDocs?: Record<string, unknown>[];
		initialTotalDocs?: number;
		initialTotalPages?: number;
		initialHasPrevPage?: boolean;
		initialHasNextPage?: boolean;
		initialPage?: number;
		initialLimit?: number;
		defaultLimit?: number;
		paginationLimits?: readonly number[];
		initialSearch?: string;
		initialNotFound?: string;
		initialSort?: SortKey[];
		initialColumns?: ColumnPrefs | null;
		initialView?: CollectionViewMode;
		canCreate?: boolean;
		/** Puede mover documentos a la papelera (access `delete` con `data.deletedAt`). */
		canTrash?: boolean;
		/** Puede borrar definitivamente (access `delete` con `data` undefined). */
		canDeletePermanently?: boolean;
		orderable?: boolean;
		manualOrderActive?: boolean;
		/** La colección admite orden manual (orderable sin `defaultSort`), aunque el sort activo sea otro. */
		manualOrderAvailable?: boolean;
		/** Columna y niveles del listado jerárquico (`admin.tree`). */
		treeField?: string;
		treeActive?: boolean;
		treeLevels?: Record<string, number>;
		trashEnabled?: boolean;
		trashView?: boolean;
		/** Id del usuario con la sesión activa: si se elimina a sí mismo desde la
		 * tabla, se cierra su sesión en lugar de refrescar el listado. */
		currentUserId?: string;
		/** Config i18n del root SSR; en un drawer dentro del Admin hereda el contexto. */
		i18n?: AdminI18nClientConfig;
		/** Modo selector para drawers (elegir documento en lugar de navegar al editor). */
		picker?: boolean;
		/** En modo picker: selección múltiple (checkboxes conectados al campo). */
		pickerMultiple?: boolean;
		pickedIds?: string[];
		fetchDocs?: (request: { page: number; limit: number; search: string }) => Promise<CollectionFetchResult>;
		autoLoad?: boolean;
		manageUrl?: boolean;
		onpick?: (doc: Record<string, unknown>) => void;
		onunpick?: (doc: Record<string, unknown>) => void;
		onpickmany?: (docs: Record<string, unknown>[]) => void;
		onunpickmany?: (docs: Record<string, unknown>[]) => void;
		oncreate?: () => void;
		onclose?: () => void;
	} = $props();
	const translation = i18n ? provideTranslation(i18n) : getTranslation();
	const { t } = translation;
	const label = $derived(resolveCollectionLabels(slug, labels, translation.i18n.language, translation.i18n.fallbackLanguage).plural);
	const resolvedDescription = $derived(
		resolveConfiguredLabel(description, translation.i18n.language, translation.i18n.fallbackLanguage, ''),
	);

	function buildAllColumns(): ColumnDef[] {
		return [
			{ name: 'id', label: 'ID', visible: false },
			...fields.map((f) => ({ name: f.name, label: f.label, visible: false })),
			{ name: 'createdAt', label: t('collections.createdAt'), visible: false },
			{ name: 'updatedAt', label: t('collections.updatedAt'), visible: false },
		];
	}

	function defaultColumnsFromConfig(): ColumnDef[] {
		const all = buildAllColumns();
		const names = defaultColumns.filter((n) => all.some((c) => c.name === n));
		const byName = new Map(all.map((c) => [c.name, c]));
		const visible = names
			.map((n) => byName.get(n))
			.filter((c): c is ColumnDef => c !== undefined)
			.map((c) => ({ ...c, visible: true }));
		const hidden = all.filter((c) => !names.includes(c.name)).map((c) => ({ ...c, visible: false }));
		return [...visible, ...hidden];
	}

	function initialColumnsValue(): ColumnPrefs | null {
		return initialColumns;
	}

	function columnsFromPrefs(prefs: ColumnPrefs | null): ColumnDef[] {
		if (!prefs || prefs.visible.length === 0) return defaultColumnsFromConfig();
		const all = buildAllColumns();
		const names = prefs.visible.filter((n) => all.some((c) => c.name === n));
		if (names.length === 0) return defaultColumnsFromConfig();
		const byName = new Map(all.map((c) => [c.name, c]));
		const visible = names
			.map((n) => byName.get(n))
			.filter((c): c is ColumnDef => c !== undefined)
			.map((c) => ({ ...c, visible: true }));
		const hidden = all.filter((c) => !names.includes(c.name)).map((c) => ({ ...c, visible: false }));
		return [...visible, ...hidden];
	}

	function initialPageValue(): number {
		return initialPage;
	}

	function initialLimitValue(): number {
		return paginationLimits.includes(initialLimit)
			? initialLimit
		: defaultLimit;
	}

	function initialItemsValue(): Record<string, unknown>[] {
		return initialDocs;
	}

	function initialTotalDocsValue(): number {
		return initialTotalDocs;
	}

	function initialTotalPagesValue(): number {
		return initialTotalPages;
	}

	function initialHasPrevPageValue(): boolean {
		return initialHasPrevPage;
	}

	function initialHasNextPageValue(): boolean {
		return initialHasNextPage;
	}

	function initialSearchValue(): string {
		return initialSearch;
	}

	function initialViewValue(): CollectionViewMode {
		return initialView;
	}

	function initialSortValue(): SortKey[] {
		return initialSort.map((key) => ({ field: key.field, direction: key.direction }));
	}

	let columnOrder = $state<ColumnDef[]>(columnsFromPrefs(initialColumnsValue()));
	let columnsPanelOpen = $state(false);
	let viewMode = $state<CollectionViewMode>(initialViewValue());
	let items = $state<Record<string, unknown>[]>(initialItemsValue());
	let levels = $state<Record<string, number>>({ ...treeLevels });
	let treeMode = $state(treeActive);
	let sortKeys = $state<SortKey[]>(initialSortValue());
	let manualOrder = $state(manualOrderActive);
	let page = $state(initialPageValue());
	let limit = $state(initialLimitValue());
	let totalPages = $state(initialTotalPagesValue());
	let totalDocs = $state(initialTotalDocsValue());
	let hasPrevPage = $state(initialHasPrevPageValue());
	let hasNextPage = $state(initialHasNextPageValue());
	let loading = $state(autoLoad === true);
	let creatingDraft = $state(false);
	let selectedIds = $state<string[]>([]);
	let searchDraft = $state(initialSearchValue());
	let searchTerm = $state(initialSearchValue());
	let notFoundId = $state(initialNotFound);
	let searchTimer: ReturnType<typeof setTimeout> | null = null;
	let reordering = $state(false);
	let orderAnnouncement = $state('');
	let deleteModalOpen = $state(false);
	let deleteTargetIds = $state<string[]>([]);
	let skipTrash = $state(false);
	let restoring = $state(false);
	let emptyTrashOpen = $state(false);

	const visibleColumns = $derived(columnOrder.filter((c) => c.visible));
	const activeSort = $derived(sortKeys[0] ?? null);
	const showOrderColumn = $derived(orderable && (manualOrderAvailable ?? manualOrderActive));
	const orderDragDisabled = $derived(!showOrderColumn || !manualOrder || reordering || loading);
	const canDelete = $derived(canTrash || canDeletePermanently);
	/** En la vista Trash, o sin permiso de trash, el borrado es definitivo (S11/S19). */
	const permanentDelete = $derived(trashView || skipTrash || !canTrash);
	const allSelected = $derived(items.length > 0 && selectedIds.length === items.length);
	const allPicked = $derived(picker && items.length > 0 && items.every((item) => isPickedItem(item)));
	const pagingStart = $derived(totalDocs === 0 ? 0 : (page - 1) * limit + 1);
	const pagingEnd = $derived(Math.min(page * limit, totalDocs));

	const pageNumbers = $derived(computePageNumbers());

	function computePageNumbers(): (number | string)[] {
		const total = totalPages;
		const current = page;
		if (total <= 10) {
			return Array.from({ length: total }, (_, i) => i + 1);
		}
		const out: (number | string)[] = [];
		const push = (n: number | string) => {
			if (out[out.length - 1] !== n) out.push(n);
		};
		push(1);
		const start = Math.max(2, current - 2);
		const end = Math.min(total - 1, current + 2);
		if (start > 2) push('…');
		for (let i = start; i <= end; i++) push(i);
		if (end < total - 1) push('…');
		push(total);
		return out;
	}

	function persistColumns() {
		const visible = columnOrder.filter((c) => c.visible).map((c) => c.name);
		fetch('/api/admin/preferences', {
			method: 'PUT',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ key: columnsKey(slug), value: { visible } }),
		}).catch(() => {
			toast.error(t('notifications.columnsSaveFailed'));
		});
	}

	function setViewMode(next: CollectionViewMode) {
		if (viewMode === next) return;
		viewMode = next;
		fetch('/api/admin/preferences', {
			method: 'PUT',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ key: collectionViewKey(slug), value: next }),
		}).catch(() => {
			toast.error(t('notifications.viewSaveFailed'));
		});
	}

	function toggleColumn(name: string) {
		const col = columnOrder.find((c) => c.name === name);
		if (!col) return;
		if (col.visible && !uploadEnabled && columnOrder.filter((c) => c.visible).length === 1) {
			toast.error(t('notifications.oneColumnRequired'));
			return;
		}
		columnOrder = columnOrder.map((c) =>
			c.name === name ? { ...c, visible: !c.visible } : c,
		);
		persistColumns();
	}

	function reorderColumns(next: ColumnDef[]) {
		columnOrder = next;
		persistColumns();
	}

	function sortKeyParam(key: SortKey): string {
		return `${key.direction === 'desc' ? '-' : ''}${key.field}`;
	}

	async function clearSelectionForSort(): Promise<boolean> {
		const hadSelection = selectedIds.length > 0;
		selectedIds = [];
		return hadSelection;
	}

	async function setSort(name: string, direction: 'asc' | 'desc') {
		if (picker) return;
		const current = sortKeys[0];
		const togglingOff =
			sortKeys.length === 1 &&
			current !== undefined &&
			current.field === name &&
			current.direction === direction;
		const hadSelection = await clearSelectionForSort();
		if (togglingOff) {
			sortKeys = [];
			manualOrder = showOrderColumn;
			treeMode = treeActive;
		} else {
			sortKeys = [{ field: name, direction }];
			manualOrder = false;
			treeMode = false;
		}
		page = 1;
		updateUrl();
		await load();
		if (hadSelection) toast.info(t('notifications.selectionCleared'));
	}

	async function setManualSort() {
		if (!showOrderColumn) return;
		if (sortKeys.length === 0 && manualOrder) return;
		const hadSelection = await clearSelectionForSort();
		sortKeys = [];
		manualOrder = true;
		treeMode = treeActive;
		page = 1;
		updateUrl();
		await load();
		if (hadSelection) toast.info(t('notifications.selectionCleared'));
	}

	function updateUrl() {
		if (!manageUrl) return;
		try {
			const url = new URL(window.location.href);
			if (page <= 1) {
				url.searchParams.delete('page');
			} else {
				url.searchParams.set('page', String(page));
			}
			if (limit === defaultLimit) {
				url.searchParams.delete('limit');
			} else {
				url.searchParams.set('limit', String(limit));
			}
			if (searchTerm === '') {
				url.searchParams.delete('search');
			} else {
				url.searchParams.set('search', searchTerm);
			}
			url.searchParams.delete('sort');
			for (const key of sortKeys) url.searchParams.append('sort', sortKeyParam(key));
			history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
		} catch {
			// noop
		}
	}

	function dismissNotFound() {
		notFoundId = '';
		if (!manageUrl) return;
		try {
			const url = new URL(window.location.href);
			url.searchParams.delete('notFound');
			history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
		} catch {
			// noop
		}
	}

	async function load() {
		loading = true;
		try {
			if (fetchDocs) {
				const data = await fetchDocs({ page, limit, search: searchTerm });
				items = data.docs ?? [];
				totalDocs = data.totalDocs ?? items.length;
				totalPages = data.totalPages ?? Math.max(1, Math.ceil(totalDocs / limit));
				hasPrevPage = data.hasPrevPage ?? page > 1;
				hasNextPage = data.hasNextPage ?? page < totalPages;
			} else {
				const params = new URLSearchParams({ page: String(page), limit: String(limit) });
				if (searchTerm !== '') params.set('search', searchTerm);
				if (draftsEnabled) params.set('draft', 'true');
				if (treeMode) params.set('tree', 'true');
				// La vista Trash tiene que conservar su filtro en cada recarga (S10):
				// sin esto, paginar/buscar/ordenar/borrar muestra documentos vivos.
				if (trashView) {
					params.set('trash', 'true');
					params.set('where[deletedAt][exists]', 'true');
				}
				for (const key of sortKeys) params.append('sort', sortKeyParam(key));
				const res = await fetch(`/api/${slug}?${params.toString()}`);
				if (!res.ok) throw new Error(`HTTP ${res.status}`);
				const data = (await res.json()) as {
					docs: Record<string, unknown>[];
					totalDocs?: number;
					totalPages?: number;
					hasPrevPage?: boolean;
					hasNextPage?: boolean;
					treeLevels?: Record<string, number>;
				};
				items = data.docs ?? [];
				if (treeMode) levels = { ...(data.treeLevels ?? {}) };
				totalDocs = data.totalDocs ?? items.length;
				totalPages = data.totalPages ?? Math.max(1, Math.ceil(totalDocs / limit));
				hasPrevPage = data.hasPrevPage ?? page > 1;
				hasNextPage = data.hasNextPage ?? page < totalPages;
			}

			const maxPage = Math.max(1, totalPages);
			if (page > maxPage) {
				page = maxPage;
				updateUrl();
				loading = false;
				await load();
				return;
			}
		} catch (e) {
			toast.error(e instanceof Error ? e.message : String(e));
		} finally {
			loading = false;
		}
	}

	async function reorderRow(id: string, anchorId: string, position: 'before' | 'after') {
		if (!orderable || !manualOrder || reordering || id === anchorId) return;
		const previous = [...items];
		const moving = items.find((item) => String(item.id) === id);
		const withoutMoving = items.filter((item) => String(item.id) !== id);
		const anchorIndex = withoutMoving.findIndex((item) => String(item.id) === anchorId);
		if (!moving || anchorIndex < 0) return;
		const insertAt = anchorIndex + (position === 'after' ? 1 : 0);
		items = [...withoutMoving.slice(0, insertAt), moving, ...withoutMoving.slice(insertAt)];
		reordering = true;
		try {
			const response = await fetch('/api/admin/reorder', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ kind: 'collection', collection: slug, id, anchorId, position }),
			});
			if (!response.ok) {
				const data = await response.json().catch(() => null);
				throw new Error(data?.errors?.[0]?.message ?? data?.error ?? `HTTP ${response.status}`);
			}
			await load();
			const newPosition = items.findIndex((item) => String(item.id) === id) + 1;
			const message = t('notifications.orderUpdated', { position: newPosition });
			orderAnnouncement = message;
			toast.success(message);
		} catch (e) {
			items = previous;
			const message = e instanceof Error ? e.message : String(e);
			orderAnnouncement = message;
			toast.error(message);
		} finally {
			reordering = false;
		}
	}

	/** Alternativa de teclado al drag (orderable O7.4): ↑/↓ mueven la fila enfocada. */
	function onOrderHandleKeydown(event: KeyboardEvent, id: unknown) {
		if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
		event.preventDefault();
		if (orderDragDisabled) return;
		const currentId = String(id);
		const index = items.findIndex((item) => String(item.id) === currentId);
		if (index < 0) return;
		const targetIndex = event.key === 'ArrowUp' ? index - 1 : index + 1;
		const target = items[targetIndex];
		if (!target) return;
		void reorderRow(currentId, String(target.id), event.key === 'ArrowUp' ? 'before' : 'after').then(async () => {
			await tick();
			const handles = Array.from(document.querySelectorAll<HTMLButtonElement>('.admin-collection-drag-handle'));
			handles.find((handle) => handle.dataset.orderId === currentId)?.focus();
		});
	}

	function onCollectionSortEnd(event: SortableEvent) {
		const { oldIndex, newIndex } = event;
		if (oldIndex === undefined || newIndex === undefined || oldIndex === newIndex) return;
		const moving = items[oldIndex];
		const anchor = items[newIndex];
		if (!moving || !anchor) return;
		void reorderRow(
			String(moving.id),
			String(anchor.id),
			oldIndex < newIndex ? 'after' : 'before',
		);
	}

	async function createDraft() {
		if (creatingDraft) return;
		creatingDraft = true;
		try {
			const response = await fetch(`/api/${encodeURIComponent(slug)}?draft=true`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({}),
			});
			if (!response.ok) {
				// Required/custom validation may need the full form before a draft can be created.
				window.location.assign(`/admin/c/${encodeURIComponent(slug)}/create`);
				return;
			}
			const result = (await response.json()) as { doc?: { id?: unknown } };
			if (result.doc?.id === undefined || result.doc.id === null) {
				throw new Error('La respuesta no incluyó el ID del documento creado.');
			}
			window.location.assign(
				`/admin/c/${encodeURIComponent(slug)}/${encodeURIComponent(String(result.doc.id))}?created=1`,
			);
		} catch (e) {
			toast.error(e instanceof Error ? e.message : String(e));
		} finally {
			creatingDraft = false;
		}
	}

	async function goToPage(p: number) {
		if (p < 1 || p === page) return;
		const hadSelection = selectedIds.length > 0;
		page = p;
		updateUrl();
		selectedIds = [];
		await load();
		if (hadSelection) toast.info(t('notifications.selectionCleared'));
	}

	async function changeLimit(next: number) {
		if (next === limit || !paginationLimits.includes(next)) return;
		const hadSelection = selectedIds.length > 0;
		limit = next;
		page = 1;
		updateUrl();
		selectedIds = [];
		await load();
		if (hadSelection) toast.info(t('notifications.selectionCleared'));
	}

	function clearSearchTimer() {
		if (searchTimer !== null) {
			clearTimeout(searchTimer);
			searchTimer = null;
		}
	}

	async function applySearch() {
		const term = searchDraft.trim();
		if (term === searchTerm) return;
		searchTerm = term;
		page = 1;
		updateUrl();
		selectedIds = [];
		await load();
	}

	function onSearchInput() {
		clearSearchTimer();
		searchTimer = setTimeout(() => applySearch(), 300);
	}

	async function clearSearch() {
		clearSearchTimer();
		searchDraft = '';
		await applySearch();
	}

	async function duplicate(id: unknown) {
		try {
			const res = await fetch(`/api/${slug}/${String(id)}/duplicate`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
			});
			if (!res.ok) {
				const data = await res.json().catch(() => null);
				throw new Error(data?.errors?.[0]?.message ?? data?.error ?? `HTTP ${res.status}`);
			}
			toast.success(t('notifications.duplicated'));
			await load();
		} catch (e) {
			toast.error(e instanceof Error ? e.message : String(e));
		}
	}

	function openDeleteModal(ids: string[]) {
		deleteTargetIds = ids;
		skipTrash = false;
		deleteModalOpen = true;
	}

	/** ¿El borrado incluye al usuario de la sesión actual? (`/admin/logout` se
	 * encarga de limpiar cookie y sesiones del adapter y mandar a login). */
	function deletedOwnUser(ids: readonly string[]): boolean {
		return currentUserId !== '' && ids.includes(currentUserId);
	}

	/** Ids de los docs efectivamente borrados por un DELETE bulk (`docs`). */
	function deletedIdsFromResponse(data: { docs?: unknown[] }): string[] {
		return (data.docs ?? []).map((d) => String((d as { id?: unknown })?.id ?? d));
	}

	async function removeOne(id: unknown) {
		openDeleteModal([String(id)]);
	}

	async function confirmDelete() {
		const ids = deleteTargetIds;
		deleteModalOpen = false;
		if (ids.length === 0) return;
		if (ids.length === 1) {
			try {
				const res = await fetch(`/api/${slug}/${encodeURIComponent(ids[0])}`, {
					method: 'DELETE',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify(permanentDelete ? { trash: false } : {}),
				});
				if (!res.ok) {
					const data = await res.json().catch(() => null);
					throw new Error(data?.errors?.[0]?.message ?? data?.error ?? `HTTP ${res.status}`);
				}
				selectedIds = selectedIds.filter((x) => x !== ids[0]);
				if (deletedOwnUser(ids)) {
					window.location.assign('/admin/logout');
					return;
				}
				toast.success(t('notifications.deleted'));
				await load();
			} catch (e) {
				toast.error(e instanceof Error ? e.message : String(e));
			}
			return;
		}
		try {
			const qs = ids.map((id) => `where[id][in]=${encodeURIComponent(id)}`).join('&');
			const res = await fetch(`/api/${slug}?${qs}`, {
				method: 'DELETE',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(permanentDelete ? { trash: false } : {}),
			});
			if (!res.ok) {
				const data = await res.json().catch(() => null);
				throw new Error(data?.errors?.[0]?.message ?? data?.error ?? `HTTP ${res.status}`);
			}
			const data = await res.json() as { docs?: unknown[]; errors?: string[] };
			selectedIds = [];
			if (deletedOwnUser([...ids, ...deletedIdsFromResponse(data)])) {
				window.location.assign('/admin/logout');
				return;
			}
			const deletedCount = data.docs?.length ?? ids.length;
			if (deletedCount > 0) {
				toast.success(t('notifications.deletedCount', { count: deletedCount }));
			}
			if (data.errors?.length) toast.error(data.errors.join('; '));
			else if (deletedCount === 0) toast.info(t('notifications.noDocumentsToDelete'));
			await load();
		} catch (e) {
			toast.error(e instanceof Error ? e.message : String(e));
		}
	}

	async function deleteSelected() {
		const ids = selectedIds;
		if (ids.length === 0) return;
		openDeleteModal([...ids]);
	}

	/** Bulk Restore de la vista Trash (S11): una llamada `restore` por documento. */
	async function restoreSelected() {
		const ids = [...selectedIds];
		if (ids.length === 0 || restoring) return;
		restoring = true;
		let restored = 0;
		const errors: string[] = [];
		try {
			for (const id of ids) {
				try {
					const res = await fetch(`/api/${slug}/${encodeURIComponent(id)}`, {
						method: 'PATCH',
						headers: { 'Content-Type': 'application/json' },
						body: JSON.stringify({ restore: true }),
					});
					if (!res.ok) {
						const data = await res.json().catch(() => null);
						errors.push(`${id}: ${data?.errors?.[0]?.message ?? data?.error ?? `HTTP ${res.status}`}`);
						continue;
					}
					restored += 1;
				} catch (e) {
					errors.push(`${id}: ${e instanceof Error ? e.message : String(e)}`);
				}
			}
		} finally {
			restoring = false;
			selectedIds = [];
			if (restored > 0) {
				toast.success(t('notifications.restoredCount', { count: restored }));
			}
			if (errors.length > 0) toast.error(errors.join('; '));
			await load();
		}
	}

	function emptyTrash() {
		emptyTrashOpen = true;
	}

	async function confirmEmptyTrash() {
		emptyTrashOpen = false;
		try {
			const res = await fetch(`/api/${slug}?where[deletedAt][exists]=true`, {
				method: 'DELETE',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ trash: false }),
			});
			if (!res.ok) {
				const data = await res.json().catch(() => null);
				throw new Error(data?.errors?.[0]?.message ?? data?.error ?? `HTTP ${res.status}`);
			}
			const data = (await res.json()) as { docs?: unknown[]; errors?: string[] };
			const deletedCount = data.docs?.length ?? 0;
			selectedIds = [];
			if (deletedCount > 0) {
				toast.success(deletedCount === 1 ? t('notifications.deletedPermanently') : t('notifications.deletedCount', { count: deletedCount }));
			}
			if (data.errors?.length) toast.error(data.errors.join('; '));
			else if (deletedCount === 0) toast.info(t('notifications.trashEmpty'));
			if (deletedOwnUser(deletedIdsFromResponse(data))) {
				window.location.assign('/admin/logout');
				return;
			}
			await load();
		} catch (e) {
			toast.error(e instanceof Error ? e.message : String(e));
		}
	}

	function isSelected(id: unknown): boolean {
		return id !== undefined && selectedIds.includes(String(id));
	}

	function toggleRow(id: unknown) {
		const key = String(id);
		selectedIds = selectedIds.includes(key)
			? selectedIds.filter((x) => x !== key)
			: [...selectedIds, key];
	}

	function toggleAll() {
		if (allSelected) {
			selectedIds = [];
		} else {
			selectedIds = items.map((i) => String(i.id));
		}
	}

	function cellField(name: string): FieldMeta | undefined {
		return fields.find((f) => f.name === name);
	}

	/** Resuelve `admin.components.Cell` desde el import map; sin ref devuelve undefined (field-components R8.3). */
	function customCell(name: string): any {
		const ref = cellField(name)?.components?.Cell;
		return ref ? (importMap as Record<string, any>)[ref] : undefined;
	}

	function formatDate(value: unknown): string {
		const d = value instanceof Date ? value : new Date(String(value));
		if (Number.isNaN(d.getTime())) return '';
		return d.toLocaleString(translation.i18n.language);
	}

	function renderRelation(field: FieldMeta, raw: unknown): string {
		const describe = (ref: unknown): string => {
			if (ref !== null && typeof ref === 'object') {
				const obj = ref as Record<string, unknown>;
				const relationTo = typeof obj.relationTo === 'string'
					? obj.relationTo
					: typeof field.relationTo === 'string'
						? field.relationTo
						: undefined;
				const relatedDoc = obj.value !== null && typeof obj.value === 'object'
					? obj.value as Record<string, unknown>
					: obj;
				const useAsTitle = relationTo ? relatedUseAsTitle[relationTo] : undefined;
				if (useAsTitle) {
					const title = relatedDoc[useAsTitle];
					if (title !== undefined && title !== null && title !== '') return String(title);
				}
				if (relatedDoc.id !== undefined) return String(relatedDoc.id);
				if (obj.value !== undefined) return String(obj.value);
				if (obj.id !== undefined) return String(obj.id);
			}
			if (ref === null || ref === undefined) return '';
			return String(ref);
		};
		if (Array.isArray(raw)) return raw.map(describe).filter(Boolean).join(', ');
		return describe(raw);
	}

	function thumbnailURL(item: Record<string, unknown>): string | undefined {
		if (typeof item.thumbnailURL === 'string' && item.thumbnailURL) return item.thumbnailURL;
		if (typeof item.mimeType !== 'string' || !item.mimeType.startsWith('image/')) return undefined;

		const sizes = item.sizes && typeof item.sizes === 'object' && !Array.isArray(item.sizes)
			? item.sizes as Record<string, unknown>
			: undefined;
		const selected = uploadThumbnailSize ? sizes?.[uploadThumbnailSize] : undefined;
		const firstSize = !uploadThumbnailSize && sizes ? Object.values(sizes)[0] : undefined;
		const variant = selected ?? firstSize;
		if (variant && typeof variant === 'object' && typeof (variant as Record<string, unknown>).url === 'string') {
			return (variant as Record<string, unknown>).url as string;
		}
		return typeof item.url === 'string' ? item.url : undefined;
	}

	function renderCell(name: string, item: Record<string, unknown>): string {
		const value = formatCell(name, item);
		if (!treeMode || !treeField || name !== treeField) return value;
		const level = levels[String(item.id)] ?? 0;
		return formatTreeCell(value, level);
	}

	function formatCell(name: string, item: Record<string, unknown>): string {
		const field = cellField(name);
		const label = resolveConfiguredLabel(columnOrder.find((column) => column.name === name)?.label ?? field?.label, translation.i18n.language, translation.i18n.fallbackLanguage, name);
		if (name === 'id') return formatCollectionCellValue(item.id, label);
		if (name === 'createdAt' || name === 'updatedAt') {
			return formatCollectionCellValue(formatDate(item[name]), label);
		}
		if (!field) return formatCollectionCellValue(undefined, label);
		const raw = item[name];
		if (raw === null || raw === undefined || raw === '') return formatCollectionCellValue(raw, label);
		switch (field.type) {
			case 'checkbox':
				return formatCollectionCellValue(raw ? '✓' : '✗', label);
			case 'date':
				return formatCollectionCellValue(formatDate(raw), label);
			case 'relationship':
				return formatCollectionCellValue(renderRelation(field, raw), label);
			case 'point':
				return formatCollectionCellValue(
					Array.isArray(raw) && raw.length === 2 ? `${raw[0]}, ${raw[1]} (lon, lat)` : raw,
					label,
				);
			default:
				return formatCollectionCellValue(raw, label);
		}
	}

	function refreshAfterHistoryRestore(event: PageTransitionEvent) {
		if (!event.persisted) return;
		selectedIds = [];
		window.location.reload();
	}

	function isPickedItem(item: Record<string, unknown>): boolean {
		return picker && item.id !== undefined && pickedIds.includes(String(item.id));
	}

	function pickItem(item: Record<string, unknown>) {
		if (!picker || !onpick) return;
		onpick(item);
	}

	function unpickItem(item: Record<string, unknown>) {
		if (!picker || !onunpick) return;
		onunpick(item);
	}

	function togglePick(item: Record<string, unknown>, checked: boolean) {
		if (checked) pickItem(item);
		else unpickItem(item);
	}

	function toggleAllPicked() {
		if (!picker) return;
		if (allPicked) {
			const picked = items.filter((item) => isPickedItem(item));
			if (picked.length > 0) {
				if (onunpickmany) onunpickmany(picked);
				else onunpick && picked.forEach((item) => onunpick(item));
			}
			return;
		}
		const unpicked = items.filter((item) => !isPickedItem(item));
		if (unpicked.length === 0) return;
		if (onpickmany) onpickmany(unpicked);
		else onpick && unpicked.forEach((item) => onpick(item));
	}

	function pickFromSurface(event: MouseEvent, item: Record<string, unknown>) {
		if (!picker) return;
		const target = event.target instanceof Element ? event.target : null;
		if (target?.closest('a, button, input, select, label')) return;
		pickItem(item);
	}

	function unpickFromSurface(event: MouseEvent, item: Record<string, unknown>) {
		if (!picker) return;
		const target = event.target instanceof Element ? event.target : null;
		if (target?.closest('input, select, label, a, .more-actions, .admin-collection-action')) return;
		if (!isPickedItem(item)) return;
		unpickItem(item);
	}

	onMount(() => {
		if (manageUrl) updateUrl();
		if (autoLoad) void load();
		window.addEventListener('pageshow', refreshAfterHistoryRestore);
		// agent-flows R4.3: refresco en sitio del listado ante `flexicms-changed`
		// sin recargar la página ni cortar el stream del chat. Los pickers de
		// drawers no se registran para no pisar el listado principal.
		const unregisterListBridge = picker
			? undefined
			: registerCollectionListBridge({
					slug,
					refresh: () => load(),
				});
		return () => {
			window.removeEventListener('pageshow', refreshAfterHistoryRestore);
			unregisterListBridge?.();
		};
	});
</script>

<section class="admin-collection gutter--left gutter--right">
	<span class="admin-order-announcement" aria-live="polite">{orderAnnouncement}</span>
	<div class="admin-collection-header">
		<div class="admin-collection-header__content">
			<div class="admin-collection-heading">
				<h1 class="admin-collection-title">{label}</h1>
				{#if canCreate}
					{#if oncreate}
						<button
							class="admin-collection-create-button"
							type="button"
							onclick={oncreate}
						>
							{t('collections.createNew')}
						</button>
					{:else if draftsEnabled && !uploadEnabled}
						<button
							class="admin-collection-create-button"
							type="button"
							disabled={creatingDraft}
							onclick={createDraft}
						>
							{creatingDraft ? t('form.creating') : t('collections.createNew')}
						</button>
					{:else}
						<a class="admin-collection-create-button" href={`/admin/c/${slug}/create`}>
							{t('collections.createNew')}
						</a>
					{/if}
				{/if}
			</div>
			<div class="admin-collection-header-actions">
				{#if uploadEnabled}
					<div class="admin-collection-view-switch" role="group" aria-label={viewMode === 'list' ? t('collections.listView') : t('collections.gridView')}>
						<button
							type="button"
							class:active={viewMode === 'list'}
							aria-pressed={viewMode === 'list'}
							onclick={() => setViewMode('list')}
						>{t('general.list')}</button>
						<button
							type="button"
							class:active={viewMode === 'grid'}
							aria-pressed={viewMode === 'grid'}
							onclick={() => setViewMode('grid')}
						>{t('general.grid')}</button>
					</div>
				{/if}
				{#if trashEnabled}
					{#if trashView}
						<a class="admin-collection-header-action" href={`/admin/c/${slug}`}>{t('collections.all', { label })}</a>
						<button class="admin-collection-header-action active" type="button" disabled aria-current="page">{t('collections.trash')}</button>
						{#if canDeletePermanently}
							<button class="admin-collection-header-action admin-collection-header-action--danger" type="button" onclick={emptyTrash}>{t('collections.emptyTrash')}</button>
						{/if}
					{:else}
						<button class="admin-collection-header-action active" type="button" disabled aria-current="page">{t('collections.all', { label })}</button>
						<a class="admin-collection-header-action" href={`/admin/c/${slug}/trash`}>{t('collections.trash')}</a>
					{/if}
				{/if}
				{#if onclose}
					<button type="button" class="admin-collection-close" aria-label={t('general.close')} title={t('general.close')} onclick={onclose}>
						<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true"><path d="M14 6L6 14M6 6L14 14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="square" /></svg>
					</button>
				{/if}
			</div>
		</div>
		{#if resolvedDescription}
			<div class="admin-collection-header__after-header-content">
				<p class="admin-collection-description">{resolvedDescription}</p>
			</div>
		{/if}
	</div>

	<div class="admin-collection-list-controls">
		<div class="admin-collection-search-wrap">
			<svg class="admin-collection-search-icon" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
			<form
				class="admin-collection-search"
				role="search"
				onsubmit={(e) => {
					e.preventDefault();
					clearSearchTimer();
					applySearch();
				}}
			>
				<input
					class="admin-collection-search-input"
					type="search"
					value={searchDraft}
					oninput={(e) => {
						searchDraft = (e.target as HTMLInputElement).value;
						onSearchInput();
					}}
					placeholder={t('collections.searchPlaceholder', { label })}
					aria-label={t('collections.searchLabel', { label })}
				/>
			</form>
			<button
				class="admin-collection-columns-button"
				class:open={columnsPanelOpen}
				type="button"
				onclick={() => (columnsPanelOpen = !columnsPanelOpen)}
			>
				{t('general.columns')}
				<svg class="icon icon--chevron" height="12" viewBox="0 0 20 20" width="12" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><path class="stroke" d="M14 8L10 12L6 8" stroke-linecap="square" fill="none" stroke="currentColor" stroke-width="2"></path></svg>
			</button>
		</div>
		{#if searchTerm !== ''}
			<span class="admin-collection-search-chip">
				{t('collections.filteringBy', { query: searchTerm })}
				<button type="button" onclick={() => clearSearch()} aria-label={t('collections.clearSearch')}>
					✕
				</button>
			</span>
		{/if}

		{#if columnsPanelOpen}
			<ColumnsPanel
				columns={columnOrder}
				ontoggle={toggleColumn}
				onreorder={reorderColumns}
			/>
		{/if}
	</div>

	{#if notFoundId !== ''}
		<div class="admin-collection-alert" role="alert">
			<span>{t('admin.documentNotFound', { id: notFoundId, collection: label })}</span>
			<button
				class="admin-collection-alert-dismiss"
				type="button"
				onclick={() => dismissNotFound()}
				aria-label={t('collections.closeAlert')}
			>
				✕
			</button>
		</div>
	{/if}

	{#if selectedIds.length > 0 && canDelete && !picker}
		<div class="admin-collection-toolbar">
			{#if trashView && canTrash}
				<button class="admin-collection-restore-batch" type="button" onclick={restoreSelected} disabled={restoring}>
					{restoring ? t('version.restoring') : t('collections.restoreSelected', { count: selectedIds.length })}
				</button>
			{/if}
			<button class="admin-collection-delete-batch" type="button" onclick={deleteSelected}>
				{trashView ? t('collections.deletePermanentlySelected', { count: selectedIds.length }) : t('collections.deleteSelected', { count: selectedIds.length })}
			</button>
		</div>
	{/if}

	{#snippet customCellContent(cellComponent: any, name: string, item: Record<string, unknown>, idx: number, editLink: string)}
		<svelte:component
			this={cellComponent}
			cellData={item[name]}
			rowData={item}
			field={cellField(name)}
			collectionSlug={slug}
			link={editLink}
			columnIndex={idx}
		/>
	{/snippet}

	{#if !uploadEnabled || viewMode === 'list'}
	<div class="admin-collection-table-wrap">
		<table class="admin-collection-table">
			<thead>
				<tr>
    				{#if showOrderColumn}
    					<th class="admin-collection-th admin-collection-th-order" scope="col" aria-label={t('collections.manualOrder')} title={t('collections.manualOrder')}>
    						<div class="sort-column sort-column--order">
    							<div class="sort-column__buttons">
    								<button
    									type="button"
    									class="sort-column__button"
    									class:sort-column__button--active={manualOrder}
    									aria-label={`Sort by ${t('collections.manualOrder')} Ascending`}
    									onclick={setManualSort}
    								>
    									<svg class="icon icon--sort" fill="none" height="20" viewBox="0 0 20 20" width="20" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><path class="fill" d="M2.5 13.3333L5.83333 16.6667M5.83333 16.6667L9.16667 13.3333M5.83333 16.6667V3.33333M9.16667 7.08333H17.5M9.16667 10.4167H15M11.6667 13.75H12.5" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"></path></svg>
    								</button>
    							</div>
    						</div>
    					</th>
    				{/if}

					{#if !picker || pickerMultiple}
						<th class="admin-collection-th-check">
							<input
								type="checkbox"
								checked={picker ? allPicked : allSelected}
								onchange={() => (picker ? toggleAllPicked() : toggleAll())}
								aria-label={t('collections.selectAllRows')}
							/>
						</th>
					{/if}
					{#if uploadEnabled}
						<th class="admin-collection-th admin-collection-th-thumbnail">
    						<div class="sort-column">
    						    <span class="sort-column__label">
    						        {t('collections.file')}
    						    </span>
    						</div>
						</th>
					{/if}
					{#each visibleColumns as col (col.name)}
						{@const colLabel = resolveConfiguredLabel(col.label, translation.i18n.language, translation.i18n.fallbackLanguage, col.name)}
						<th class="admin-collection-th">
						    <div class="sort-column">
								<span class="sort-column__label">
								    {colLabel}
								</span>
								{#if !picker}
									<div class="sort-column__buttons">
										<button
											type="button"
											class="sort-column__button sort-column__asc"
											class:sort-column__button--active={activeSort?.field === col.name && activeSort.direction === 'asc'}
											aria-label={`Sort by ${colLabel} Ascending`}
											onclick={() => setSort(col.name, 'asc')}
										>
											<svg class="icon icon--chevron" viewBox="0 0 20 20" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><path class="stroke" d="M14 8L10 12L6 8" stroke-linecap="square"></path></svg>
										</button>
										<button
											type="button"
											class="sort-column__button sort-column__desc"
											class:sort-column__button--active={activeSort?.field === col.name && activeSort.direction === 'desc'}
											aria-label={`Sort by ${colLabel} Descending`}
											onclick={() => setSort(col.name, 'desc')}
										>
											<svg class="icon icon--chevron" viewBox="0 0 20 20" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><path class="stroke" d="M14 8L10 12L6 8" stroke-linecap="square"></path></svg>
										</button>
									</div>
								{/if}
							</div>
						</th>
					{/each}
					{#if !picker}
						<th class="admin-collection-th admin-collection-th-actions">
						    <div class="sort-column">
								<span class="sort-column__label">
						            {t('collections.actions')}
								</span>
	                        </div>
						</th>
					{/if}
				</tr>
			</thead>
			<tbody
				use:sortableList={{
					disabled: orderDragDisabled,
					draggable: '.admin-collection-sortable',
					handle: '.admin-collection-drag-handle',
					onEnd: onCollectionSortEnd,
				}}
			>
				{#each items as item (item.id)}
					<!-- svelte-ignore a11y_click_events_have_key_events -->
					<!-- svelte-ignore a11y_no_static_element_interactions -->
					<tr
						class="admin-collection-row"
						class:admin-collection-sortable={!orderDragDisabled}
						class:admin-collection-row--pickable={picker}
						class:admin-collection-row--picked={isPickedItem(item)}
						onclick={picker ? (event) => pickFromSurface(event, item) : undefined}
						ondblclick={picker ? (event) => unpickFromSurface(event, item) : undefined}
					>
    					{#if showOrderColumn}
    						<td class="admin-collection-td-order">
    							<button
    								type="button"
    								class="admin-collection-drag-handle"
    								class:admin-collection-drag-handle--disabled={orderDragDisabled}
    								data-order-id={String(item.id)}
    								aria-label={t('fields.dragToReorder')}
    								aria-keyshortcuts="ArrowUp ArrowDown"
    								title={`${t('fields.dragToReorder')} (↑/↓)`}
    								disabled={orderDragDisabled}
    								onkeydown={(event) => onOrderHandleKeydown(event, item.id)}
    							>
    								<svg viewBox="0 0 20 20" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    									<circle cx="8" cy="5.3333" r="0.6667" fill="currentColor"></circle>
    									<circle cx="8" cy="10" r="0.6667" fill="currentColor"></circle>
    									<circle cx="8" cy="14.6667" r="0.6667" fill="currentColor"></circle>
    									<circle cx="12" cy="5.3333" r="0.6667" fill="currentColor"></circle>
    									<circle cx="12" cy="10" r="0.6667" fill="currentColor"></circle>
    									<circle cx="12" cy="14.6667" r="0.6667" fill="currentColor"></circle>
    								</svg>
    							</button>
    						</td>
    					{/if}

						{#if !picker || pickerMultiple}
							<td class="admin-collection-td-check">
								<input
									type="checkbox"
									checked={picker ? isPickedItem(item) : isSelected(item.id)}
									onchange={(event) => (picker ? togglePick(item, event.currentTarget.checked) : toggleRow(item.id))}
									aria-label={t('collections.selectRow')}
								/>
							</td>
						{/if}

						{#if uploadEnabled}
							<td class="admin-collection-td-thumbnail">
								{#if picker}
									<button
										type="button"
										class="admin-collection-thumb-button"
										onclick={() => pickItem(item)}
										aria-label={`${t('general.select')} ${String(item.filename ?? t('collections.file'))}`}
									>
										{#if thumbnailURL(item)}
											<img src={thumbnailURL(item)} alt={String(item.alt ?? item.filename ?? '')} loading="lazy" />
										{:else}
											<span class="admin-collection-file-placeholder" aria-hidden="true">{String(item.filename ?? t('collections.file')).split('.').pop()?.toUpperCase()}</span>
										{/if}
									</button>
								{:else}
									<a href={`/admin/c/${slug}/${trashView ? 'trash/' : ''}${item.id}`} aria-label={`Editar ${String(item.filename ?? 'archivo')}`}>
										{#if thumbnailURL(item)}
											<img src={thumbnailURL(item)} alt={String(item.alt ?? item.filename ?? '')} loading="lazy" />
										{:else}
											<span class="admin-collection-file-placeholder" aria-hidden="true">{String(item.filename ?? t('collections.file')).split('.').pop()?.toUpperCase()}</span>
										{/if}
									</a>
								{/if}
							</td>
						{/if}
						{#each visibleColumns as col, idx (col.name)}
							{@const cellComponent = customCell(col.name)}
							{@const editLink = `/admin/c/${slug}/${trashView ? 'trash/' : ''}${item.id}`}
							<td class="admin-collection-td">
								{#if cellComponent}
									{#if idx === 0}
										{#if picker}
											<button type="button" class="admin-collection-cell-link admin-collection-cell-pick" onclick={() => pickItem(item)}>
												{@render customCellContent(cellComponent, col.name, item, idx, editLink)}
											</button>
										{:else}
											<a class="admin-collection-cell-link" href={editLink}>
												{@render customCellContent(cellComponent, col.name, item, idx, editLink)}
											</a>
										{/if}
									{:else}
										{@render customCellContent(cellComponent, col.name, item, idx, editLink)}
									{/if}
								{:else if idx === 0}
									{#if picker}
										<button type="button" class="admin-collection-cell-link admin-collection-cell-pick" onclick={() => pickItem(item)}>
											{renderCell(col.name, item)}
										</button>
									{:else}
										<a class="admin-collection-cell-link" href={editLink}>
											{renderCell(col.name, item)}
										</a>
									{/if}
								{:else}
									{renderCell(col.name, item)}
								{/if}
							</td>
						{/each}
						{#if !picker}
							<td class="admin-collection-td-actions">
								<button
									class="admin-collection-action"
									type="button"
									onclick={() => duplicate(item.id)}
								>
									{t('collections.duplicate')}
								</button>
								<button
									class="admin-collection-action admin-collection-action-danger"
									type="button"
									onclick={() => removeOne(item.id)}
								>
									{t('collections.delete')}
								</button>
							</td>
						{/if}
					</tr>
{:else}
				{#if !loading}
					<tr>
						<td
							class="admin-collection-empty"
							colspan={visibleColumns.length + (picker && !pickerMultiple ? 0 : 1) + (picker ? 0 : 1) + (uploadEnabled ? 1 : 0) + (showOrderColumn ? 1 : 0)}
						>
							{#if searchTerm !== ''}
								{t('collections.noSearchResults', { query: searchTerm })}
								<button
									class="admin-collection-clear-search"
									type="button"
									onclick={() => clearSearch()}
								>
									{t('collections.clearSearch')}
								</button>
							{:else}
								{t('collections.noDocuments')}
							{/if}
						</td>
					</tr>
				{/if}
			{/each}
			</tbody>
		</table>
	</div>
	{:else}
		<div class="admin-collection-grid" role="list">
			{#each items as item (item.id)}
				<!-- svelte-ignore a11y_click_events_have_key_events -->
				<!-- svelte-ignore a11y_no_static_element_interactions -->
				<article
					class="admin-collection-card"
					class:admin-collection-card--pickable={picker}
					class:admin-collection-card--picked={isPickedItem(item)}
					role="listitem"
					onclick={picker ? (event) => pickFromSurface(event, item) : undefined}
					ondblclick={picker ? (event) => unpickFromSurface(event, item) : undefined}
				>
					{#if picker}
						<button
							type="button"
							class="admin-collection-card-preview"
							onclick={() => pickItem(item)}
							aria-label={`${t('general.select')} ${String(item.filename ?? item.alt ?? t('collections.file'))}`}
						>
							{#if thumbnailURL(item)}
								<img src={thumbnailURL(item)} alt={String(item.alt ?? item.filename ?? '')} loading="lazy" />
							{:else}
								<span class="admin-collection-file-placeholder" aria-hidden="true">{String(item.filename ?? t('collections.file')).split('.').pop()?.toUpperCase()}</span>
							{/if}
						</button>
					{:else}
						<a
							class="admin-collection-card-preview"
							href={`/admin/c/${slug}/${trashView ? 'trash/' : ''}${item.id}`}
							aria-label={t('collections.selectFile', { label: String(item.filename ?? t('collections.file')) })}
						>
							{#if thumbnailURL(item)}
								<img src={thumbnailURL(item)} alt={String(item.alt ?? item.filename ?? '')} loading="lazy" />
							{:else}
								<span class="admin-collection-file-placeholder" aria-hidden="true">{String(item.filename ?? t('collections.file')).split('.').pop()?.toUpperCase()}</span>
							{/if}
						</a>
					{/if}
					<div class="admin-collection-card-body">
						{#if picker}
							<button type="button" class="admin-collection-card-filename" onclick={() => pickItem(item)}>
								{String(item.filename ?? item.alt ?? t('collections.file'))}
							</button>
						{:else}
							<a class="admin-collection-card-filename" href={`/admin/c/${slug}/${trashView ? 'trash/' : ''}${item.id}`}>
								{String(item.filename ?? item.alt ?? t('collections.file'))}
							</a>
						{/if}
						{#if typeof item.caption === 'string' && item.caption}
							<p>{item.caption}</p>
						{/if}
					</div>
					{#if !picker || pickerMultiple}
						<div class="admin-collection-card-actions">
							<label class="admin-collection-card-select">
								<input
									type="checkbox"
									checked={picker ? isPickedItem(item) : isSelected(item.id)}
									onchange={(event) => (picker ? togglePick(item, event.currentTarget.checked) : toggleRow(item.id))}
									aria-label={t('collections.selectFile', { label: String(item.filename ?? t('collections.file')) })}
								/>
								{t('collections.select')}
							</label>
							{#if !picker}
								<MoreActionsMenu
									compact
									label={t('collections.actions')}
									actions={[
										{ label: t('collections.duplicate'), onSelect: () => void duplicate(item.id) },
										{ label: t('collections.delete'), onSelect: () => void removeOne(item.id) },
									]}
								/>
							{/if}
						</div>
					{/if}
				</article>
			{/each}
			{#if items.length === 0 && !loading}
				<p class="admin-collection-grid-empty">
					{#if searchTerm !== ''}
						{t('collections.noSearchResults', { query: searchTerm })}
						<button class="admin-collection-clear-search" type="button" onclick={() => clearSearch()}>
							{t('collections.clearSearch')}
						</button>
					{:else}
						{t('collections.noDocuments')}
					{/if}
				</p>
			{/if}
		</div>
	{/if}

	{#if totalDocs > 0}
		<div class="admin-collection-pagination">
			{#if totalPages > 1}
				<nav class="admin-collection-pagination-nav" aria-label={t('general.pageSummary', { start: pagingStart, end: pagingEnd, total: totalDocs })}>
					<button
						type="button"
						class="admin-collection-page-nav"
						disabled={!hasPrevPage}
						aria-label={t('general.previousPage')}
						onclick={() => goToPage(page - 1)}
					>
						<svg viewBox="0 0 16 16" aria-hidden="true">
							<path d="M10 3 5 8l5 5" />
						</svg>
					</button>
					<button
						type="button"
						class="admin-collection-page-nav"
						disabled={!hasNextPage}
						aria-label={t('general.nextPage')}
						onclick={() => goToPage(page + 1)}
					>
						<svg viewBox="0 0 16 16" aria-hidden="true">
							<path d="m6 3 5 5-5 5" />
						</svg>
					</button>
					{#each pageNumbers as n, idx (idx)}
						{#if typeof n === 'number'}
							<button
								type="button"
								class="admin-collection-page-number"
								class:active={n === page}
								aria-current={n === page ? 'page' : undefined}
								onclick={() => goToPage(n)}
							>
								{n}
							</button>
						{:else}
							<span class="admin-collection-page-ellipsis" aria-hidden="true">{n}</span>
						{/if}
					{/each}
				</nav>
			{/if}

			<div class="admin-collection-pagination-meta">
				<span class="admin-collection-pagination-info">{t('general.pageSummary', { start: pagingStart, end: pagingEnd, total: totalDocs })}</span>
				<PerPageSelect value={limit} options={paginationLimits} onchange={changeLimit} />
			</div>
		</div>
	{/if}
<ConfirmModal
		open={deleteModalOpen}
		title={t('collections.confirmDeletion')}
		message={!canTrash || trashView
			? t('collections.confirmDeletePermanently', { count: deleteTargetIds.length, label })
			: trashEnabled
				? t('collections.confirmMoveToTrash', { count: deleteTargetIds.length, label })
				: t('collections.confirmDelete', { count: deleteTargetIds.length, label })}
		checkboxLabel={trashEnabled && !trashView && canTrash && canDeletePermanently ? t('collections.skipTrash') : null}
		bind:checked={skipTrash}
		onCancel={() => (deleteModalOpen = false)}
		onConfirm={confirmDelete}
	/>
	<ConfirmModal
		open={emptyTrashOpen}
		title={t('collections.confirmEmptyTrash')}
		message={t('collections.confirmEmptyTrashMessage', { count: totalDocs, label })}
		onCancel={() => (emptyTrashOpen = false)}
		onConfirm={confirmEmptyTrash}
	/>
</section>

<Toaster position="bottom-right" richColors />

<style>
	.admin-collection {
		padding-bottom: var(--admin-space-3);
	}

	.admin-order-announcement {
		position: absolute;
		width: 1px;
		height: 1px;
		padding: 0;
		margin: -1px;
		overflow: hidden;
		clip: rect(0, 0, 0, 0);
		white-space: nowrap;
		border: 0;
	}

	.admin-collection-header {
		display: flex;
		flex-direction: column;
		gap: 15px;
		margin-block-end: 20px;
	}

	.admin-collection-header__content {
		display: flex;
		align-items: flex-end;
		justify-content: space-between;
		gap: var(--admin-space-3);
		width: 100%;
	}

	.admin-collection-heading {
		display: flex;
		align-items: flex-end;
		gap: 10px;
	}

	.admin-collection-header__after-header-content {
		width: 100%;
	}

	.admin-collection-title {
		margin: 0;
	}

	.admin-collection-description {
		margin: 0;
        color: var(--theme-elevation-800);
        font-size: 13px;
	}

	.admin-collection-header-actions {
        display: flex;
        align-items: center;
        gap: 10px;
        flex-wrap: wrap;
        margin-bottom: 4px;
	}

	.admin-collection-header-action {
		padding-inline: 12px;
		padding-block: 4px;
		border: none;
		border-radius: var(--admin-radius-sm);
		background: transparent;
		color: var(--theme-elevation-800);
		font-size: 13px;
		font-weight: 600;
		line-height: 22px;
		border: 1px solid transparent;
		text-decoration: none;
		cursor: pointer;
		white-space: nowrap;
	}

	.admin-collection-header-action:hover {
		background: var(--theme-elevation-100);
		color: var(--theme-elevation-800);
	}

	.admin-collection-header-action.active,
	.admin-collection-header-action:disabled {
		color: var(--theme-elevation-800);
		font-weight: 600;
		background: var(--theme-elevation-100);
		cursor: default;
	}

	.admin-collection-close {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 30px;
		height: 30px;
		padding: 0;
		border: 0;
		border-radius: 3px;
		background: transparent;
		color: var(--theme-elevation-800);
		cursor: pointer;
	}

	.admin-collection-close:hover {
		background: var(--theme-elevation-100);
	}

	.admin-collection-close:focus-visible {
		outline: 2px solid var(--admin-accent);
		outline-offset: 2px;
	}

	.admin-collection-actions {
		display: flex;
		align-items: center;
		gap: var(--admin-space-2);
		flex-wrap: wrap;
	}

	.admin-collection-columns-button {
    	padding: 0 8px;
        border: none;
        border-radius: var(--admin-radius-sm);
        background: var(--theme-elevation-150);
        color: var(--theme-elevation-800);
        font-size: 13px;
        cursor: pointer;
        white-space: nowrap;
        line-height: 24px;
        display: flex;
        align-items: center;
	}

	.admin-collection-columns-button:hover {
		background: var(--theme-elevation-100);
		color: var(--theme-elevation-800);
	}

	.admin-collection-columns-button .icon--chevron {
        display: inline-block;
        transition: transform 0.15s ease;
        width: 18px;
        height: 18px;

        path {
            fill: none;
            stroke: var(--theme-elevation-800);
            stroke-width: 1px;
            vector-effect: non-scaling-stroke;
        }
	}

	.admin-collection-columns-button.open .icon--chevron {
		transform: rotate(180deg);
	}

	.admin-collection-view-switch {
		display: inline-flex;
		border: 1px solid var(--admin-border);
		border-radius: var(--admin-radius-sm);
		overflow: hidden;
	}

	.admin-collection-view-switch button {
		padding: var(--admin-space-1) var(--admin-space-2);
		border: 0;
		background: var(--admin-bg);
		color: var(--admin-fg-muted);
		font-size: 0.85rem;
		cursor: pointer;
	}

	.admin-collection-view-switch button + button {
		border-inline-start: 1px solid var(--admin-border);
	}

	.admin-collection-view-switch button.active {
		background: var(--admin-accent);
		color: var(--admin-accent-fg);
	}

	.admin-collection-create-button {
		padding-inline: 8px;
		height: 24px;
		border: 1px solid transparent;
		border-radius: 3px;
		background: var(--theme-elevation-150);
		color: var(--theme-elevation-800);
		font: inherit;
		font-size: 13px;
		font-weight: 400;
		line-height: 22px;
		text-decoration: none;
		cursor: pointer;
		white-space: nowrap;
		margin-bottom: 4px;
	}

	.admin-collection-create-button:hover:not(:disabled) {
		background: var(--theme-elevation-100);
		color: var(--theme-elevation-800);
	}

	.admin-collection-create-button:disabled {
		opacity: 0.65;
		cursor: wait;
	}

	.admin-collection-list-controls {
		display: flex;
		flex-direction: column;
		gap: 10px;
		margin-block-end: 20px;
	}

	.admin-collection-search-wrap {
		display: flex;
		align-items: center;
		gap: var(--admin-space-2);
		height: 46px;
		padding-left: 1rem;
		padding-right: 10px;
		background: var(--theme-elevation-50);
		border-radius: 4px;
	}

	.admin-collection-search-icon {
		color: var(--admin-fg-muted);
		flex-shrink: 0;
	}

	.admin-collection-search {
		display: flex;
		gap: var(--admin-space-2);
		flex: 1 1 auto;
	}

	.admin-collection-search-input {
		flex: 1;
		padding: var(--admin-space-2);
		border: none;
		border-radius: var(--admin-radius-sm);
		background: transparent;
		color: var(--admin-fg);
	}

	.admin-collection-search-wrap:focus-within {
		box-shadow: none;
		outline: none;
	}

	.admin-collection-search-input:focus {
		outline: none;
		border-color: var(--admin-accent);
	}

	.admin-collection-search-chip {
		display: inline-flex;
		align-items: center;
		gap: var(--admin-space-2);
		padding: var(--admin-space-1) var(--admin-space-2);
		border: 1px solid var(--admin-accent);
		border-radius: var(--admin-radius-sm);
		background: var(--admin-bg-subtle);
		color: var(--admin-accent);
		font-size: 0.85rem;
		white-space: nowrap;
	}

	.admin-collection-search-chip button {
		border: none;
		background: transparent;
		color: inherit;
		cursor: pointer;
		font-size: 0.85rem;
		padding: 0;
	}

	.admin-collection-clear-search {
		margin-inline-start: var(--admin-space-2);
		padding: var(--admin-space-1) var(--admin-space-2);
		border: 1px solid var(--admin-border);
		border-radius: var(--admin-radius-sm);
		background: var(--admin-bg);
		color: var(--admin-accent);
		font-size: 0.8rem;
		cursor: pointer;
	}

	.admin-collection-clear-search:hover {
		border-color: var(--admin-accent);
	}

	.admin-collection-alert {
		display: flex;
		align-items: flex-start;
		gap: var(--admin-space-2);
		margin-block-end: var(--admin-space-3);
		padding: var(--admin-space-2) var(--admin-space-3);
		border-radius: var(--admin-radius-sm);
		background: var(--theme-error-100);
		color: var(--theme-error-700);
		font-size: 0.85rem;
	}

	.admin-collection-alert span {
		flex: 1 1 auto;
	}

	.admin-collection-alert-dismiss {
		padding: 0;
		border: none;
		background: transparent;
		color: inherit;
		font-size: 0.85rem;
		line-height: 1;
		cursor: pointer;
	}

	.admin-collection-toolbar {
		display: flex;
		gap: var(--admin-space-2);
		margin-block-end: var(--admin-space-2);
	}
	.admin-collection-restore-batch {
		padding: var(--admin-space-1) var(--admin-space-3);
		border: 1px solid var(--admin-border);
		border-radius: var(--admin-radius-sm);
		background: var(--admin-bg);
		color: var(--admin-fg);
		cursor: pointer;
	}
	.admin-collection-restore-batch:disabled {
		opacity: 0.6;
		cursor: default;
	}
	.admin-collection-header-action--danger {
		color: var(--theme-error-600);
	}
	.admin-collection-delete-batch {
		padding: var(--admin-space-1) var(--admin-space-3);
		border: 1px solid var(--theme-error-600);
		border-radius: var(--admin-radius-sm);
		background: var(--theme-elevation-0);
		color: var(--theme-error-600);
		font-size: 0.85rem;
		cursor: pointer;
	}

	.admin-collection-delete-batch:hover {
		background: var(--theme-error-600);
		color: var(--color-base-0);
	}

	.admin-collection-table-wrap {
		overflow-x: auto;
		margin-block-end: 20px;
	}

	.admin-collection-table {
		width: 100%;
		border-collapse: collapse;
		font-size: 13px;
	}

	.admin-collection-table th,
	.admin-collection-table td {
		padding: 9px 12px;
		text-align: left;
		white-space: nowrap;
	}

	.sort-column {
		display: flex;
		align-items: center;
		gap: 10px;
	}

	.sort-column--order {
		justify-content: center;
		height: 30px;
	}

	.sort-column__label {
		font-weight: 400;
		color: var(--theme-elevation-400);
	}

	.sort-column__buttons {
		display: flex;
		align-items: center;
	}

	.sort-column__button {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 20px;
		height: 30px;
		padding: 5px 0;
		border: 0;
		background: transparent;
		color: var(--theme-elevation-1000);
		opacity: 0.3;
		cursor: pointer;
	}

	.sort-column__button:hover {
		opacity: 0.6;
	}

	.sort-column__button--active {
		opacity: 0.7;
	}

	.sort-column__button svg {
		display: block;
		width: 20px;
		height: 20px;
	}

	.sort-column__asc svg {
		transform: rotate(180deg);
	}

	.sort-column__button .stroke {
		fill: none;
		stroke: currentColor;
		stroke-width: 1px;
	}

	.sort-column__button:focus-visible {
		outline: 2px solid var(--admin-accent);
		outline-offset: 2px;
	}

	.admin-collection-row {
	    &:nth-child(odd) {
			background: var(--theme-elevation-50);
			border-radius: 3px;

			td:first-child {
                border-top-left-radius: inherit;
                border-bottom-left-radius: inherit;
			}

			td:last-child {
                border-top-right-radius: inherit;
                border-bottom-right-radius: inherit;
            }
		}

		&.admin-collection-row--pickable {
			cursor: pointer;
		}

		&.admin-collection-row--pickable:hover {
			background: var(--theme-elevation-100);
		}

		&.admin-collection-row--picked {
			box-shadow: inset 2px 0 0 var(--admin-accent);
		}
	}

	.admin-collection-th-check,
	.admin-collection-td-check {
		width: 2.5rem;
		text-align: center;
	}

	.admin-collection-th-order,
	.admin-collection-td-order {
		width: 48px;
		min-width: 48px;
		max-width: 48px;
		padding: 9px 0 !important;
		text-align: center !important;
	}

	.admin-collection-drag-handle {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 20px;
		height: 20px;
		padding: 0;
		border: 0;
		background: transparent;
		color: var(--theme-elevation-1000);
		cursor: grab;
		touch-action: none;
	}

	.admin-collection-drag-handle svg {
		display: block;
		width: 20px;
		height: 20px;
	}

	.admin-collection-drag-handle:disabled,
	.admin-collection-drag-handle--disabled {
		opacity: 0.3;
		cursor: not-allowed;
	}

	.admin-collection-sortable .admin-collection-drag-handle {
		cursor: grab;
		touch-action: none;
	}

	.admin-collection-drag-handle:focus-visible {
		outline: 2px solid var(--admin-accent);
		outline-offset: 2px;
	}
	.admin-collection-th-actions,
	.admin-collection-td-actions {
		white-space: nowrap;
	}

	.admin-collection-th-thumbnail,
	.admin-collection-td-thumbnail {
		width: 4.5rem;
		min-width: 4.5rem;
		padding-inline: var(--admin-space-2) !important;
		text-align: center !important;
	}

	.admin-collection-td-thumbnail a,
	.admin-collection-thumb-button {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 3rem;
		height: 3rem;
		padding: 0;
		border: 0;
		border-radius: var(--admin-radius-sm);
		overflow: hidden;
		background: var(--admin-bg-subtle);
		cursor: pointer;
	}

	.admin-collection-thumb-button:focus-visible,
	.admin-collection-card-preview:focus-visible,
	.admin-collection-card-filename:focus-visible,
	.admin-collection-cell-pick:focus-visible {
		outline: 2px solid var(--admin-accent);
		outline-offset: 2px;
	}

	.admin-collection-td-thumbnail img {
		display: block;
		width: 100%;
		height: 100%;
		object-fit: cover;
	}

	.admin-collection-file-placeholder {
		max-width: 100%;
		padding: 0.2rem;
		font-size: 0.65rem;
		font-weight: 700;
		color: var(--admin-fg-muted);
		text-overflow: ellipsis;
		overflow: hidden;
	}

	.admin-collection-grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(min(100%, 15rem), 1fr));
		gap: var(--admin-space-3);
		align-items: start;
		margin-block-end: var(--admin-space-3);
	}

	.admin-collection-card {
		display: flex;
		flex-direction: column;
		min-width: 0;
		overflow: hidden;
		border: 1px solid var(--theme-elevation-150);
		border-radius: var(--admin-radius-sm);
		background: var(--theme-elevation-50);
		transition: border-color 0.12s ease;
	}

	.admin-collection-card--pickable {
		cursor: pointer;
	}

	.admin-collection-card--pickable:hover {
		border-color: var(--theme-elevation-250);
	}

	.admin-collection-card--picked {
		border-color: var(--admin-accent);
		box-shadow: 0 0 0 1px var(--admin-accent);
	}

	.admin-collection-card-preview {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 100%;
		aspect-ratio: 4 / 3;
		padding: 0;
		border: 0;
		overflow: hidden;
		background: var(--theme-elevation-100);
		cursor: pointer;
		text-decoration: none;
	}

	.admin-collection-card-preview img {
		display: block;
		width: 100%;
		height: 100%;
		object-fit: cover;
	}

	.admin-collection-card-preview .admin-collection-file-placeholder {
		font-size: 1rem;
	}

	.admin-collection-card-body {
		min-width: 0;
		padding: 10px 12px;
	}

	.admin-collection-card-filename {
		display: block;
		width: 100%;
		padding: 0;
		border: 0;
		background: none;
		color: var(--theme-elevation-800);
		font: inherit;
		font-size: 13px;
		font-weight: 500;
		line-height: 20px;
		text-align: left;
		text-decoration: none;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		cursor: pointer;
	}

	.admin-collection-card-filename:hover {
		color: var(--admin-accent);
	}

	.admin-collection-card-body p {
		margin: 2px 0 0;
		color: var(--theme-elevation-500);
		font-size: 12px;
		line-height: 18px;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.admin-collection-card-actions {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--admin-space-2);
		min-height: 36px;
		padding: 0 8px 8px 12px;
	}

	.admin-collection-card-select {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		color: var(--theme-elevation-450);
		font-size: 12px;
		cursor: pointer;
	}

	.admin-collection-card-select input {
		margin: 0;
		accent-color: var(--admin-accent);
	}

	.admin-collection-grid-empty {
		grid-column: 1 / -1;
		padding: var(--admin-space-4);
		border: 1px solid var(--admin-border);
		border-radius: var(--admin-radius-md);
		color: var(--admin-fg-muted);
		text-align: center;
	}

	.admin-collection-td {
		max-width: 24rem;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.admin-collection-cell-link {
		color: currentColor;
	}

	.admin-collection-cell-pick {
		padding: 0;
		border: 0;
		background: transparent;
		font: inherit;
		text-align: left;
		cursor: pointer;
	}

	.admin-collection-action {
		padding: var(--admin-space-1) var(--admin-space-2);
		border: 1px solid var(--admin-border);
		border-radius: var(--admin-radius-sm);
		background: var(--admin-bg);
		color: var(--admin-fg);
		font-size: 0.8rem;
		cursor: pointer;
	}

	.admin-collection-action:hover {
		border-color: var(--admin-accent);
		color: var(--admin-accent);
	}

	.admin-collection-action-danger:hover {
		border-color: var(--theme-error-600);
		color: var(--theme-error-600);
	}

	.admin-collection-empty {
		padding-block: var(--admin-space-4);
		text-align: center;
		color: var(--admin-fg-muted);
	}

	/* paginación */
	.admin-collection-pagination {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--admin-space-3);
		flex-wrap: wrap;
		margin-block-start: 12px;
	}

	.admin-collection-pagination-nav {
		display: flex;
		align-items: center;
	}

	.admin-collection-pagination-nav button,
	.admin-collection-page-number {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-width: 30px;
		height: 30px;
		padding: 10px;
		border: none;
		border-radius: var(--admin-radius-sm);
		background: transparent;
		color: var(--admin-fg-muted);
		font-size: 13px;
		line-height: 1;
		cursor: pointer;
	}

	.admin-collection-page-nav svg {
		width: 14px;
		height: 14px;
		fill: none;
		stroke: currentColor;
		stroke-width: 1.5;
		stroke-linecap: round;
		stroke-linejoin: round;
	}

	.admin-collection-pagination-nav button:hover:not(:disabled),
	.admin-collection-page-number:hover {
		background: var(--theme-elevation-100);
		color: var(--admin-fg);
	}

	.admin-collection-pagination-nav button:disabled {
		color: var(--theme-elevation-300);
		cursor: default;
	}

	.admin-collection-page-nav + .admin-collection-page-number,
	.admin-collection-page-nav + .admin-collection-page-ellipsis {
		margin-inline-start: 5px;
	}

	.admin-collection-pagination-nav button:focus-visible,
	.admin-collection-page-number:focus-visible {
		outline: 2px solid var(--admin-accent);
		outline-offset: 1px;
	}

	.admin-collection-page-number {
	    margin-right: 5px;
	}

	.admin-collection-page-number.active {
		background: var(--theme-elevation-100);
		color: var(--admin-fg);
		font-weight: 600;
	}

	.admin-collection-page-ellipsis {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-width: 1.75rem;
		height: 1.75rem;
		color: var(--admin-fg-muted);
		font-size: 13px;
	}

	.admin-collection-pagination-meta {
		display: flex;
		align-items: center;
		gap: 1.25rem;
		margin-left: auto;
	}

	.admin-collection-pagination-info {
		font-size: 13px;
		color: var(--admin-fg-muted);
		white-space: nowrap;
	}

	@media (max-width: 720px) {
		.admin-collection {
			padding: var(--admin-space-3);
		}
	}

</style>
