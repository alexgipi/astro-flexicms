<script lang="ts">
	import type { FormFieldMeta } from '@flexicms/core/admin/form-meta';
	import { getContext, tick, untrack } from 'svelte';
	import { resolveConfiguredLabel } from '@flexicms/core/flexi/labels';
	import type { ConfiguredLabel } from '@flexicms/core/flexi/types';
	import type { OpenFormDrawer } from '@flexicms/core/admin/form-drawer';
	import { sortableList, type SortableEvent } from '@flexicms/core/admin/sortable';
	import { createLatestRequestTracker, mergeJoinRowsWithLatestDocs } from '../../lib/admin/join-refresh';
	import ColumnsPanel from './ColumnsPanel.svelte';
	import { getTranslation } from '../../svelte-i18n.svelte';
	const translation = getTranslation();
	const { t } = translation;

	interface JoinValue {
		docs?: unknown[];
		hasNextPage?: boolean;
		totalDocs?: number;
	}

	interface Column {
		name: string;
		label: ConfiguredLabel;
		useAsTitle?: string;
	}

	interface ColumnState extends Column {
		visible: boolean;
	}

	let {
		field,
		label = '',
		controlId = undefined,
		required = false,
		value,
		mode,
		path,
		parentCollection,
		parentId,
		draftsEnabled = false,
		data = {},
		sibling = {},
		openFormDrawer,
		onJoinRefresh,
		disabled = false,
	}: {
		field: FormFieldMeta;
		label?: string;
		controlId?: string;
		required?: boolean;
		value: unknown;
		mode: 'create' | 'edit';
		path: string;
		parentCollection: string;
		parentId?: unknown;
		draftsEnabled?: boolean;
		data?: Record<string, unknown>;
		sibling?: Record<string, unknown>;
		openFormDrawer?: OpenFormDrawer;
		onJoinRefresh?: (path: string, value: unknown) => void;
		disabled?: boolean;
	} = $props();

	const join = $derived((value && typeof value === 'object' && !Array.isArray(value) ? value : {}) as JoinValue);
	let optimisticDocs = $state<unknown[] | null>(null);
	const docs = $derived(optimisticDocs ?? (Array.isArray(join.docs) ? join.docs : []));

	function resolveDefaultColumns(): Column[] {
		return Array.isArray(field.joinColumns) && field.joinColumns.length > 0
			? (field.joinColumns as Column[])
			: [{ name: 'id', label: 'ID' }];
	}

	function buildColumnOrder(): ColumnState[] {
		const defaults = resolveDefaultColumns();
		const defaultNames = new Set(defaults.map((col) => col.name));
		const available = Array.isArray(field.joinAvailableColumns) && field.joinAvailableColumns.length > 0
			? (field.joinAvailableColumns as Column[])
			: defaults;
		const merged: Column[] = [];
		const seen = new Set<string>();
		for (const col of [...defaults, ...available]) {
			if (seen.has(col.name)) continue;
			seen.add(col.name);
			merged.push(col);
		}
		return merged.map((col) => ({ ...col, visible: defaultNames.has(col.name) }));
	}

	let columnOrder = $state<ColumnState[]>(buildColumnOrder());
	const visibleColumns = $derived(columnOrder.filter((col) => col.visible));
	let columnsPanelOpen = $state(false);
	let sortColumn = $state<string | null>(null);
	let sortDirection = $state<'asc' | 'desc'>('asc');
	const columnsPanelId = $derived(`jf-columns-${path.replace(/\./g, '-')}`);

	const target = $derived(field.relationTo ?? '');
	const joinTypeLabel = $derived(
		resolveConfiguredLabel(field.joinTypeLabel, translation.i18n.language, translation.i18n.fallbackLanguage, 'relacionado'),
	);
	const parentID = $derived(
		typeof parentId === 'string' || typeof parentId === 'number' ? String(parentId) : '',
	);
	const allowCreate = $derived(
		!disabled && mode === 'edit' && field.allowCreate !== false && target !== '' && parentCollection !== '' && parentID !== '',
	);
	let editableIds = $state<string[]>([]);
	let canCreateTarget = $state(false);
	let checkingActions = $state(true);
	let reordering = $state(false);
	let reorderMessage = $state('');
	let reorderError = $state('');
	let pendingKeyboardFocusId = $state<string | null>(null);
	const refreshRequests = createLatestRequestTracker();
	const latestRelatedDocs = new Map<string, Record<string, unknown>>();
	const manualOrderActive = $derived(field.orderable === true && field.manualOrderActive === true);

	$effect(() => {
		if (!parentCollection || !parentID || !target || mode !== 'edit') {
			editableIds = [];
			canCreateTarget = false;
			checkingActions = false;
			return;
		}
		// Dependencia estable: solo los IDs de las filas del Join. `data`/`sibling`
		// son proxies `$state` del draft que cambian con cada oninput; leerlos sin
		// tracking (al serializar el body) evita refetchear permisos en cada tecla.
		const idsKey = docs
			.map((doc) => String((doc as Record<string, unknown>).id ?? ''))
			.filter(Boolean)
			.join('|');
		const ids = idsKey === '' ? [] : idsKey.split('|');
		const controller = new AbortController();
		checkingActions = true;
		editableIds = [];
		canCreateTarget = false;
		const body = untrack(() => JSON.stringify({
			intent: 'joinPermissions',
			ownerCollection: parentCollection,
			ownerId: parentID,
			fieldPath: path,
			targetCollection: target,
			targetIds: ids,
			data,
			siblingData: sibling,
		}));
		fetch('/api/admin/related-form', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			signal: controller.signal,
			body,
		})
			.then(async (response) => {
				const result = await response.json() as { editableIds?: string[]; canCreate?: boolean };
				if (!response.ok || controller.signal.aborted) return;
				editableIds = result.editableIds ?? [];
				canCreateTarget = result.canCreate === true;
			})
			.catch(() => {
				if (!controller.signal.aborted) {
					editableIds = [];
					canCreateTarget = false;
				}
			})
			.finally(() => {
				if (!controller.signal.aborted) checkingActions = false;
			});
		return () => controller.abort();
	});

	function toggleColumn(name: string) {
		const target = columnOrder.find((col) => col.name === name);
		if (!target) return;
		if (target.visible && columnOrder.filter((col) => col.visible).length <= 1) return;
		columnOrder = columnOrder.map((col) =>
			col.name === name ? { ...col, visible: !col.visible } : col,
		);
	}

	function onColumnsReorder(next: { name: string; label: ConfiguredLabel; visible: boolean }[]) {
		columnOrder = next as ColumnState[];
	}

	function setSort(name: string, direction: 'asc' | 'desc') {
		if (sortColumn === name && sortDirection === direction) {
			sortColumn = null;
			sortDirection = 'asc';
			return;
		}
		sortColumn = name;
		sortDirection = direction;
	}

	function setManualSort() {
		sortColumn = null;
		sortDirection = 'asc';
	}

	function nestedValue(value: unknown, fieldPath: string): unknown {
		return fieldPath.split('.').filter(Boolean).reduce<unknown>((current, part) => {
			if (!current || typeof current !== 'object' || Array.isArray(current)) return undefined;
			return (current as Record<string, unknown>)[part];
		}, value);
	}

	async function refreshJoin(updatedDoc?: Record<string, unknown>) {
		if (!parentCollection || !parentID) return;
		const requestSequence = refreshRequests.next();
		const updatedId = updatedDoc?.id;
		if (updatedId !== undefined && updatedId !== null) {
			latestRelatedDocs.set(String(updatedId), updatedDoc);
		}
		try {
			const url = `/api/${encodeURIComponent(parentCollection)}/${encodeURIComponent(parentID)}${draftsEnabled ? '?draft=true' : ''}`;
			const response = await fetch(url);
			if (!response.ok) return;
			const parent = await response.json() as Record<string, unknown> | null;
			if (!parent || !refreshRequests.isLatest(requestSequence)) return;
			let refreshedValue = nestedValue(parent, path);
			const joinValue = refreshedValue && typeof refreshedValue === 'object' && !Array.isArray(refreshedValue)
				? refreshedValue as JoinValue
				: undefined;
			if (joinValue && Array.isArray(joinValue.docs) && updatedId !== undefined && updatedId !== null) {
				const docResponse = await fetch(`/api/${encodeURIComponent(target)}/${encodeURIComponent(String(updatedId))}?draft=true&depth=1`);
				if (docResponse.ok) {
					const freshest = await docResponse.json() as Record<string, unknown> | null;
					if (!refreshRequests.isLatest(requestSequence)) return;
					if (freshest) latestRelatedDocs.set(String(updatedId), freshest);
				}
			}
			if (joinValue && Array.isArray(joinValue.docs)) {
				const rows = mergeJoinRowsWithLatestDocs(joinValue.docs, latestRelatedDocs);
				refreshedValue = { ...joinValue, docs: rows };
			}
			if (!refreshRequests.isLatest(requestSequence)) return;
			onJoinRefresh?.(path, refreshedValue);
		} catch {
			// El formulario conserva la tabla actual si no se puede refrescar el Join.
		}
	}

	// agent-flows R4.3/R4.4: recarga las filas del join cuando cambia la
	// revisión de referencias (sin depender de un submit del formulario).
	const getReferencesRevision = getContext<(() => number) | undefined>(
		'flexicms:referencesRevision',
	);
	let lastReferencesRevision = untrack(() => getReferencesRevision?.() ?? 0);
	$effect(() => {
		const revision = getReferencesRevision?.() ?? 0;
		if (revision === lastReferencesRevision) return;
		lastReferencesRevision = revision;
		if (mode === 'edit' && parentCollection && parentID) void refreshJoin();
	});

	async function reorderRow(id: string, anchorId: string, position: 'before' | 'after') {
		if (!manualOrderActive || disabled || reordering || sortColumn !== null || !parentID || !editableIds.includes(id) || id === anchorId) return;
		const previous = [...docs];
		const moving = previous.find((doc) => String((doc as Record<string, unknown>).id ?? '') === id);
		const rest = previous.filter((doc) => String((doc as Record<string, unknown>).id ?? '') !== id);
		const anchorIndex = rest.findIndex((doc) => String((doc as Record<string, unknown>).id ?? '') === anchorId);
		if (!moving || anchorIndex < 0) return;
		const insertAt = anchorIndex + (position === 'after' ? 1 : 0);
		const next = [...rest.slice(0, insertAt), moving, ...rest.slice(insertAt)];
		optimisticDocs = next;
		onJoinRefresh?.(path, { ...join, docs: next });
		reordering = true;
		reorderMessage = '';
		reorderError = '';
		try {
			const response = await fetch('/api/admin/reorder', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ kind: 'join', ownerCollection: parentCollection, ownerId: parentID, fieldPath: path, id, anchorId, position }),
			});
			if (!response.ok) {
				const result = await response.json().catch(() => null);
				throw new Error(result?.errors?.[0]?.message ?? result?.error ?? `HTTP ${response.status}`);
			}
			optimisticDocs = null;
			await refreshJoin();
			reorderMessage = t('notifications.orderUpdated', { position: next.findIndex((doc) => String((doc as Record<string, unknown>).id ?? '') === id) + 1 });
		} catch (error) {
			optimisticDocs = previous;
			onJoinRefresh?.(path, { ...join, docs: previous });
			reorderError = error instanceof Error ? error.message : String(error);
		} finally {
			reordering = false;
		}
	}

	function onJoinSortEnd(event: SortableEvent) {
		const { oldIndex, newIndex } = event;
		if (oldIndex === undefined || newIndex === undefined || oldIndex === newIndex) return;
		const moving = displayedDocs[oldIndex] as Record<string, unknown> | undefined;
		const anchor = displayedDocs[newIndex] as Record<string, unknown> | undefined;
		const id = String(moving?.id ?? '');
		const anchorId = String(anchor?.id ?? '');
		if (!id || !anchorId) return;
		void reorderRow(id, anchorId, oldIndex < newIndex ? 'after' : 'before');
	}

	/** Alternativa de teclado al drag (orderable O7.4): ↑/↓ mueven la fila enfocada. */
	function onJoinReorderKeydown(event: KeyboardEvent, id: string) {
		if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
		event.preventDefault();
		if (!manualOrderActive || disabled || reordering || sortColumn !== null) return;
		const rows = displayedDocs as Array<Record<string, unknown>>;
		const index = rows.findIndex((doc) => String(doc.id ?? '') === id);
		if (index < 0) return;
		const targetIndex = event.key === 'ArrowUp' ? index - 1 : index + 1;
		const target = rows[targetIndex];
		const targetId = String(target?.id ?? '');
		if (!targetId) return;
		pendingKeyboardFocusId = id;
		void reorderRow(id, targetId, event.key === 'ArrowUp' ? 'before' : 'after');
	}

	// El reorden del Join revalida permisos de las filas (checkingActions) y
	// re-renderiza: recupera el foco en el handle movido cuando vuelve a estar activo.
	$effect(() => {
		const id = pendingKeyboardFocusId;
		if (!id || reordering || checkingActions || !editableIds.includes(id)) return;
		if (typeof document === 'undefined') return;
		pendingKeyboardFocusId = null;
		void tick().then(() => {
			const handles = Array.from(document.querySelectorAll<HTMLButtonElement>('.jf-drag-handle'));
			handles.find((handle) => handle.dataset.orderId === id)?.focus();
		});
	});

	function openEdit(doc: Record<string, unknown>, event: MouseEvent) {
		const id = doc.id;
		if (disabled || !openFormDrawer || id === undefined || id === null || !editableIds.includes(String(id))) return;
		let lastRelatedDoc: Record<string, unknown> = doc;
		openFormDrawer({
			ownerCollection: parentCollection,
			ownerId: parentID,
			ownerMode: mode,
			fieldPath: path,
			fieldType: 'join',
			targetCollection: target,
			action: 'edit',
			targetId: String(id),
			data,
			siblingData: sibling,
			returnFocus: event.currentTarget as HTMLElement,
			callbacks: {
				onSaved: (savedDoc) => { lastRelatedDoc = savedDoc; return refreshJoin(savedDoc); },
				onDeleted: (deletedId) => { latestRelatedDocs.delete(deletedId); return refreshJoin(); },
				onDuplicated: (duplicatedDoc) => { lastRelatedDoc = duplicatedDoc; return refreshJoin(duplicatedDoc); },
				onClosed: () => refreshJoin(lastRelatedDoc),
			},
		});
	}

	function openCreate(event: MouseEvent) {
		if (disabled || !openFormDrawer || !allowCreate || !canCreateTarget) return;
		let lastRelatedDoc: Record<string, unknown> | undefined;
		openFormDrawer({
			ownerCollection: parentCollection,
			ownerId: parentID,
			ownerMode: mode,
			fieldPath: path,
			fieldType: 'join',
			targetCollection: target,
			action: 'create',
			data,
			siblingData: sibling,
			returnFocus: event.currentTarget as HTMLElement,
			callbacks: {
				onCreated: (createdDoc) => { lastRelatedDoc = createdDoc; return refreshJoin(createdDoc); },
				onSaved: (savedDoc) => { lastRelatedDoc = savedDoc; return refreshJoin(savedDoc); },
				onClosed: () => refreshJoin(lastRelatedDoc),
			},
		});
	}

	function formatDate(value: unknown): string {
		const d = value instanceof Date ? value : new Date(String(value));
		if (Number.isNaN(d.getTime())) return '';
		return d.toLocaleString(translation.i18n.language);
	}

	function cellText(raw: unknown, col: Column): string {
		if (col.name === 'createdAt' || col.name === 'updatedAt') return formatDate(raw);
		if (raw === null || raw === undefined) return '—';
		const useAsTitle = col.useAsTitle;
		const describe = (ref: unknown): string => {
			if (ref !== null && typeof ref === 'object') {
				const obj = ref as Record<string, unknown>;
				if (useAsTitle && obj[useAsTitle] !== undefined && obj[useAsTitle] !== null && obj[useAsTitle] !== '') {
					return String(obj[useAsTitle]);
				}
				if (obj.id !== undefined) return String(obj.id);
				return '';
			}
			if (ref === undefined) return '';
			return String(ref);
		};
		if (Array.isArray(raw)) return raw.map(describe).filter(Boolean).join(', ');
		return describe(raw);
	}

	function compareDocs(a: Record<string, unknown>, b: Record<string, unknown>, col: Column): number {
		const aRaw = a[col.name];
		const bRaw = b[col.name];
		if (col.name === 'createdAt' || col.name === 'updatedAt') {
			const aTime = new Date(String(aRaw)).getTime();
			const bTime = new Date(String(bRaw)).getTime();
			if (!Number.isNaN(aTime) && !Number.isNaN(bTime)) return aTime - bTime;
		}
		if (typeof aRaw === 'number' && typeof bRaw === 'number') return aRaw - bRaw;
		return cellText(aRaw, col).localeCompare(cellText(bRaw, col), translation.i18n.language, {
			numeric: true,
			sensitivity: 'base',
		});
	}

	const displayedDocs = $derived.by(() => {
		if (!sortColumn) return docs;
		const col = columnOrder.find((entry) => entry.name === sortColumn) ?? ({
			name: sortColumn,
			label: sortColumn,
			visible: true,
		} as ColumnState);
		const direction = sortDirection === 'asc' ? 1 : -1;
		return [...docs].sort((a, b) =>
			direction * compareDocs(a as Record<string, unknown>, b as Record<string, unknown>, col),
		);
	});
</script>

<div class="jf">
	{#if reorderMessage}<p class="jf-reorder-ok" role="status">{reorderMessage}</p>{/if}
	{#if reorderError}<p class="jf-reorder-error" role="alert">{reorderError}</p>{/if}
	<span class="jf-sr-only" aria-live="polite">{reorderMessage || reorderError}</span>
	<div class="jf-header">
		<h4 class="jf-title">
			<label class="jf-label" for={controlId}>
				{label}
				{#if required}<span class="jf-required">*</span>{/if}
			</label>
		</h4>
		<div class="jf-actions">
			{#if allowCreate}
				<button
					type="button"
					class="jf-add-new"
					title={checkingActions ? 'Comprobando permisos…' : canCreateTarget ? t('fields.createRelatedDocument') : 'Sin permiso para crear documentos relacionados'}
					disabled={checkingActions || !canCreateTarget || !openFormDrawer}
					onclick={openCreate}
				>
					{t('fields.addNew', { label: joinTypeLabel })}
				</button>
			{/if}
			<button
				type="button"
				class="jf-columns-toggle"
				class:jf-columns-toggle--open={columnsPanelOpen}
				aria-controls={columnsPanelId}
				aria-expanded={columnsPanelOpen}
				onclick={() => (columnsPanelOpen = !columnsPanelOpen)}
			>
				<span class="jf-pill-label">{t('general.columns')}</span>
				<span class="jf-pill-icon">
					<svg viewBox="0 0 20 20" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><path class="stroke" d="M14 8L10 12L6 8" stroke-linecap="square"></path></svg>
				</span>
			</button>
		</div>
	</div>
	{#if columnsPanelOpen}
		<ColumnsPanel id={columnsPanelId} columns={columnOrder} ontoggle={toggleColumn} onreorder={onColumnsReorder} />
	{/if}
	{#if docs.length === 0}
		<p class="jf-empty">{t('fields.noResults')}</p>
	{:else}
		<div class="jf-table-wrap">
			<table class="jf-table">
				<thead>
					<tr>
						{#if manualOrderActive}
							<th class="jf-order-head" scope="col" aria-label={t('fields.manualOrder')} title={t('fields.manualOrder')}>
								<div class="jf-sort-header">
									<div class="jf-sort-buttons">
										<button
											type="button"
											class="jf-sort-button jf-order-sort-button"
											class:jf-sort-button--active={sortColumn === null}
											aria-label={`Sort by ${t('fields.manualOrder')} Ascending`}
											onclick={setManualSort}
										>
											<svg class="icon icon--sort" fill="none" height="20" viewBox="0 0 20 20" width="20" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><path class="fill" d="M2.5 13.3333L5.83333 16.6667M5.83333 16.6667L9.16667 13.3333M5.83333 16.6667V3.33333M9.16667 7.08333H17.5M9.16667 10.4167H15M11.6667 13.75H12.5" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"></path></svg>
										</button>
									</div>
								</div>
							</th>
						{/if}
						{#each visibleColumns as col, idx (col.name)}
							{@const colLabel = resolveConfiguredLabel(col.label, translation.i18n.language, translation.i18n.fallbackLanguage, col.name)}
							<th scope="col" class:jf-first-data={idx === 0} class:jf-last-data={idx === visibleColumns.length - 1}>
								<div class="jf-sort-column">
									<span class="jf-sort-label">{colLabel}</span>
									<div class="jf-sort-buttons">
										<button
											type="button"
											class="jf-sort-button jf-sort-button--asc"
											class:jf-sort-button--active={sortColumn === col.name && sortDirection === 'asc'}
											aria-label={`Sort by ${colLabel} Ascending`}
											onclick={() => setSort(col.name, 'asc')}
										>
											<svg viewBox="0 0 20 20" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><path class="stroke" d="M14 8L10 12L6 8" stroke-linecap="square"></path></svg>
										</button>
										<button
											type="button"
											class="jf-sort-button jf-sort-button--desc"
											class:jf-sort-button--active={sortColumn === col.name && sortDirection === 'desc'}
											aria-label={`Sort by ${colLabel} Descending`}
											onclick={() => setSort(col.name, 'desc')}
										>
											<svg viewBox="0 0 20 20" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><path class="stroke" d="M14 8L10 12L6 8" stroke-linecap="square"></path></svg>
										</button>
									</div>
								</div>
							</th>
						{/each}
					</tr>
				</thead>
				<tbody
					use:sortableList={{
						disabled: !manualOrderActive || disabled || checkingActions || reordering || sortColumn !== null,
						draggable: 'tr.jf-sortable-row',
						handle: '.jf-drag-handle',
						onEnd: onJoinSortEnd,
					}}
				>
					{#each displayedDocs as doc (String((doc as Record<string, unknown>).id ?? JSON.stringify(doc)))}
						{@const rowId = String((doc as Record<string, unknown>).id ?? '')}
						{@const dragDisabled = !manualOrderActive || disabled || checkingActions || reordering || sortColumn !== null || !editableIds.includes(rowId)}
						<tr
							class:jf-sortable-row={!dragDisabled}
						>
							{#if manualOrderActive}
								<td class="jf-order-cell">
									<button
										type="button"
										class="jf-drag-handle"
										class:jf-drag-handle--disabled={dragDisabled}
										data-order-id={rowId}
										aria-label={t('fields.dragToReorder')}
										aria-keyshortcuts="ArrowUp ArrowDown"
										title={`${t('fields.dragToReorder')} (↑/↓)`}
										disabled={dragDisabled}
										onkeydown={(event) => onJoinReorderKeydown(event, rowId)}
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
							{#each visibleColumns as col, idx (col.name)}
								{@const cellValue = cellText((doc as Record<string, unknown>)[col.name], col)}
								<td class:jf-first-data={idx === 0} class:jf-last-data={idx === visibleColumns.length - 1}>
									{#if idx === 0}
										<div class="jf-drawer-link">
											<span class="jf-value">{col.name === 'id' ? `ID: ${cellValue}` : cellValue}</span>
											{#if !disabled && parentCollection && parentID && (doc as Record<string, unknown>).id !== undefined && (doc as Record<string, unknown>).id !== null}
												<button
													type="button"
													class="jf-edit"
													aria-label={`Editar ${cellValue}`}
													title={checkingActions ? 'Comprobando permisos…' : editableIds.includes(String((doc as Record<string, unknown>).id)) ? 'Editar documento' : 'Sin permiso para editar'}
													disabled={checkingActions || !openFormDrawer || !editableIds.includes(String((doc as Record<string, unknown>).id))}
													onclick={(event) => openEdit(doc as Record<string, unknown>, event)}
												>
													<svg viewBox="0 0 20 20" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><path class="stroke" d="M9.68531 4.62938H5.2634C4.92833 4.62938 4.60698 4.76248 4.37004 4.99942C4.13311 5.23635 4 5.5577 4 5.89278V14.7366C4 15.0717 4.13311 15.393 4.37004 15.63C4.60698 15.8669 4.92833 16 5.2634 16H14.1072C14.4423 16 14.7636 15.8669 15.0006 15.63C15.2375 15.393 15.3706 15.0717 15.3706 14.7366V10.3147M13.7124 4.39249C13.9637 4.14118 14.3046 4 14.66 4C15.0154 4 15.3562 4.14118 15.6075 4.39249C15.8588 4.6438 16 4.98464 16 5.34004C16 5.69544 15.8588 6.03629 15.6075 6.28759L9.91399 11.9817C9.76399 12.1316 9.57868 12.2413 9.37515 12.3008L7.56027 12.8314C7.50591 12.8472 7.44829 12.8482 7.39344 12.8341C7.33859 12.8201 7.28853 12.7915 7.24849 12.7515C7.20845 12.7115 7.17991 12.6614 7.16586 12.6066C7.15181 12.5517 7.15276 12.4941 7.16861 12.4397L7.69924 10.6249C7.75896 10.4215 7.86888 10.2364 8.01888 10.0866L13.7124 4.39249Z" stroke-linecap="square"></path></svg>
												</button>
											{/if}
										</div>
									{:else}
										{cellValue}
									{/if}
								</td>
							{/each}
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	{/if}
	{#if join.hasNextPage && target !== ''}
		<div class="jf-footer">
			<a class="jf-link" href={`/admin/c/${target}`} target="_blank" rel="noopener noreferrer">{t('fields.viewAll')}</a>
		</div>
	{/if}
</div>

<style>
	.jf {
		display: block;
	}

	.jf-header {
		display: flex;
		justify-content: space-between;
		align-items: flex-start;
		gap: 20px;
		margin: 0 0 20px;
	}

	.jf-title {
		margin: 0;
		font-size: 16px;
		font-weight: 500;
		line-height: 20px;
		letter-spacing: -0.375px;
		color: var(--theme-elevation-800);
	}

	.jf-label {
		display: flex;
		align-items: center;
		gap: 5px;
		padding-bottom: 5px;
		font-size: 13px;
		font-weight: 400;
		line-height: 20px;
		color: var(--theme-elevation-800);
		cursor: default;
	}

	.jf-required {
		color: var(--theme-error-500);
	}

	.jf-actions {
		display: flex;
		align-items: center;
		gap: 20px;
	}

	.jf-add-new {
		display: block;
		height: 22px;
		margin: 0;
		padding: 0;
		border: 0;
		border-radius: 3px;
		background: transparent;
		color: var(--theme-elevation-1000);
		font: inherit;
		font-size: 13px;
		font-weight: 400;
		line-height: 22px;
		white-space: nowrap;
		cursor: pointer;
	}

	.jf-add-new:disabled {
		opacity: 0.5;
		cursor: not-allowed;
	}

	.jf-columns-toggle {
		display: flex;
		align-items: center;
		height: 24px;
		padding: 0 8px;
		border: 0;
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

	.jf-columns-toggle:hover {
		background: var(--theme-elevation-100);
	}

	.jf-add-new:focus-visible,
	.jf-columns-toggle:focus-visible,
	.jf-sort-button:focus-visible,
	.jf-edit:focus-visible {
		outline: 2px solid var(--admin-accent);
		outline-offset: 2px;
	}

	.jf-pill-label {
		display: block;
		font-size: 13px;
		font-weight: 400;
		line-height: 24px;
	}

	.jf-pill-icon {
		display: block;
		flex: 0 0 18px;
		width: 18px;
		height: 18px;
		cursor: pointer;
	}

	.jf-pill-icon svg {
		display: block;
		width: 18px;
		height: 18px;
	}

	.jf-columns-toggle .jf-pill-icon {
		transition: transform 0.15s ease;
	}

	.jf-columns-toggle--open .jf-pill-icon {
		transform: rotate(180deg);
	}

	.stroke {
		fill: none;
		stroke: currentColor;
		stroke-width: 1px;
	}

	.jf-empty {
		margin: 0;
		font-size: 13px;
		color: var(--theme-elevation-400);
	}

	.jf-table-wrap {
		max-width: 100%;
		overflow-x: auto;
	}

	.jf-table {
		width: 100%;
		border-collapse: collapse;
		font-size: 13px;
		line-height: 20px;
	}

	.jf-table th,
	.jf-table td {
		padding: 6px;
		text-align: left;
		vertical-align: middle;
		border: 1px solid var(--theme-elevation-100);
	}

	.jf-table th:first-child,
	.jf-table td:first-child,
	.jf-table th.jf-first-data,
	.jf-table td.jf-first-data {
		padding-left: 12px;
	}

	.jf-table th:last-child,
	.jf-table td:last-child,
	.jf-table th.jf-last-data,
	.jf-table td.jf-last-data {
		padding-right: 12px;
	}

	.jf-table thead th {
		color: var(--theme-elevation-400);
		font-weight: 400;
		white-space: nowrap;
	}

	.jf-table thead th:first-child {
		border-top-left-radius: 3px;
	}

	.jf-table thead th:last-child {
		border-top-right-radius: 3px;
	}

	.jf-table tbody td {
		color: var(--theme-elevation-1000);
	}

	.jf-table tbody tr:nth-child(odd) td {
		background: var(--theme-elevation-50);
	}

	.jf-table tbody tr:nth-child(odd) td:first-child {
		border-top-left-radius: 3px;
		border-bottom-left-radius: 3px;
	}

	.jf-table tbody tr:nth-child(odd) td:last-child {
		border-top-right-radius: 3px;
		border-bottom-right-radius: 3px;
	}

	.jf-order-head,
	.jf-order-cell {
		width: 44px;
		min-width: 44px;
		max-width: 44px;
		padding: 6px 0 !important;
		text-align: center !important;
		white-space: nowrap;
	}

	.jf-sort-column {
		display: flex;
		align-items: center;
		gap: 10px;
		height: 30px;
	}

	.jf-sort-header {
		display: flex;
		align-items: center;
		justify-content: center;
		height: 30px;
	}

	.jf-sort-label {
		font-weight: 400;
		color: var(--theme-elevation-400);
	}

	.jf-sort-buttons {
		display: flex;
		align-items: center;
	}

	.jf-sort-button {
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

	.jf-sort-button:hover {
		opacity: 0.6;
	}

	.jf-sort-button--active {
		opacity: 0.7;
	}

	.jf-sort-button svg {
		display: block;
		width: 20px;
		height: 20px;
	}

	.jf-sort-button--asc svg {
		transform: rotate(180deg);
	}

	.jf-drag-handle {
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

	.jf-drag-handle svg {
		display: block;
		width: 20px;
		height: 20px;
	}

	.jf-drag-handle:disabled,
	.jf-drag-handle--disabled {
		opacity: 0.3;
		cursor: not-allowed;
	}

	.jf-sortable-row .jf-drag-handle {
		cursor: grab;
		touch-action: none;
	}

	.jf-reorder-ok,
	.jf-reorder-error {
		margin: 0 0 10px;
		font-size: 0.8rem;
	}

	.jf-reorder-ok {
		color: var(--admin-accent);
	}

	.jf-reorder-error {
		color: var(--theme-error-600);
	}

	.jf-sr-only {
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

	.jf-drawer-link {
		display: flex;
		align-items: center;
		gap: 10px;
		min-width: 0;
	}

	.jf-value {
		display: inline-flex;
		align-items: center;
		max-width: 100%;
		overflow-wrap: anywhere;
	}

	.jf-edit {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		flex: 0 0 auto;
		width: 20px;
		height: 20px;
		padding: 0;
		border: 0;
		background: transparent;
		color: var(--theme-elevation-1000);
		cursor: pointer;
	}

	.jf-edit svg {
		display: block;
		width: 20px;
		height: 20px;
	}

	.jf-edit:disabled {
		opacity: 0.5;
		cursor: not-allowed;
	}

	.jf-footer {
		display: flex;
		align-items: center;
		gap: var(--admin-space-3);
		margin-top: 10px;
		font-size: 13px;
		color: var(--theme-elevation-400);
	}

	.jf-link {
		color: var(--admin-accent);
		text-decoration: none;
	}

	.jf-link:hover {
		text-decoration: underline;
	}
</style>
