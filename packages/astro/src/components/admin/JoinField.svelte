<script lang="ts">
	import type { FormFieldMeta } from '@flexicms/core/admin/form-meta';
	import { resolveConfiguredLabel } from '@flexicms/core/flexi/labels';
	import type { ConfiguredLabel } from '@flexicms/core/flexi/types';
	import type { OpenFormDrawer } from '@flexicms/core/admin/form-drawer';
	import { sortableList, type SortableEvent } from '@flexicms/core/admin/sortable';
	import { createLatestRequestTracker, mergeJoinRowsWithLatestDocs } from '../../lib/admin/join-refresh';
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

	let {
		field,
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
	const columns = $derived(
		Array.isArray(field.joinColumns) && field.joinColumns.length > 0
			? (field.joinColumns as Column[])
			: [{ name: 'id', label: 'ID' }],
	);
	const target = $derived(field.relationTo ?? '');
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
		const controller = new AbortController();
		const ids = docs.map((doc) => String((doc as Record<string, unknown>).id ?? '')).filter(Boolean);
		checkingActions = true;
		editableIds = [];
		canCreateTarget = false;
		fetch('/api/admin/related-form', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			signal: controller.signal,
			body: JSON.stringify({
				intent: 'joinPermissions',
				ownerCollection: parentCollection,
				ownerId: parentID,
				fieldPath: path,
				targetCollection: target,
				targetIds: ids,
				data,
				siblingData: sibling,
			}),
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

	async function reorderRow(id: string, anchorId: string, position: 'before' | 'after') {
		if (!manualOrderActive || disabled || reordering || !parentID || !editableIds.includes(id) || id === anchorId) return;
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
		const moving = docs[oldIndex] as Record<string, unknown> | undefined;
		const anchor = docs[newIndex] as Record<string, unknown> | undefined;
		const id = String(moving?.id ?? '');
		const anchorId = String(anchor?.id ?? '');
		if (!id || !anchorId) return;
		void reorderRow(id, anchorId, oldIndex < newIndex ? 'after' : 'before');
	}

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
</script>

<div class="jf">
	{#if reorderMessage}<p class="jf-reorder-ok" role="status">{reorderMessage}</p>{/if}
	{#if reorderError}<p class="jf-reorder-error" role="alert">{reorderError}</p>{/if}
	<span class="jf-sr-only" aria-live="polite">{reorderMessage || reorderError}</span>
	{#if docs.length === 0}
		<p class="jf-empty">{t('fields.noResults')}</p>
	{:else}
		<div class="jf-table-wrap">
			<table class="jf-table">
				<thead>
					<tr>
						{#if manualOrderActive}
						<th class="jf-order-head" scope="col" aria-label={t('fields.manualOrder')} title={t('fields.manualOrder')}>
								<svg class="icon icon--sort" fill="none" height="20" viewBox="0 0 20 20" width="20" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><path class="fill" d="M2.5 13.3333L5.83333 16.6667M5.83333 16.6667L9.16667 13.3333M5.83333 16.6667V3.33333M9.16667 7.08333H17.5M9.16667 10.4167H15M11.6667 13.75H12.5" stroke="var(--theme-elevation-800)" stroke-linecap="round" stroke-linejoin="round"></path></svg>
							</th>
						{/if}
						{#each columns as col (col.name)}
			<th>{resolveConfiguredLabel(col.label, translation.i18n.language, translation.i18n.fallbackLanguage, col.name)}</th>
						{/each}
					</tr>
				</thead>
				<tbody
					use:sortableList={{
						disabled: !manualOrderActive || disabled || checkingActions || reordering,
						draggable: 'tr.jf-sortable-row',
						handle: '.jf-drag-handle',
						onEnd: onJoinSortEnd,
					}}
				>
					{#each docs as doc (String((doc as Record<string, unknown>).id ?? JSON.stringify(doc)))}
						<tr
							class:jf-sortable-row={manualOrderActive && !disabled && !checkingActions && !reordering && editableIds.includes(String((doc as Record<string, unknown>).id ?? ''))}
						>
						{#if manualOrderActive}
							<td class="jf-order-cell">
								<span class="jf-drag-handle" aria-hidden="true" title={t('fields.dragToReorder')}>⠿</span>
							</td>
						{/if}
							{#each columns as col, idx (col.name)}
								<td>
									{#if idx === 0}
										<span class="jf-first-cell">
											<span class="jf-value">{col.name === 'id' ? `ID: ${cellText((doc as Record<string, unknown>)[col.name], col)}` : cellText((doc as Record<string, unknown>)[col.name], col)}</span>
											{#if !disabled && parentCollection && parentID && (doc as Record<string, unknown>).id !== undefined && (doc as Record<string, unknown>).id !== null}
												<button
													type="button"
													class="jf-edit"
													aria-label={`Editar ${cellText((doc as Record<string, unknown>)[col.name], col)}`}
													title={checkingActions ? 'Comprobando permisos…' : editableIds.includes(String((doc as Record<string, unknown>).id)) ? 'Editar documento' : 'Sin permiso para editar'}
													disabled={checkingActions || !openFormDrawer || !editableIds.includes(String((doc as Record<string, unknown>).id))}
													onclick={(event) => openEdit(doc as Record<string, unknown>, event)}
												>
													<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10.8 2.2 13.8 5.2M2.5 13.5l2.7-.5 7.7-7.7a1.4 1.4 0 0 0-2-2l-7.7 7.7-.7 2.5Z"/><path d="M8.5 13.5h5"/></svg>
												</button>
											{/if}
										</span>
									{:else}
										{cellText((doc as Record<string, unknown>)[col.name], col)}
									{/if}
								</td>
							{/each}
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	{/if}
	<div class="jf-footer">
		<span>
			{docs.length}
			{#if join.totalDocs !== undefined}
				de {join.totalDocs}
			{:else if join.hasNextPage}
				o más
			{/if}
		</span>
		{#if join.hasNextPage && target !== ''}
			<a class="jf-link" href={`/admin/c/${target}`} target="_blank" rel="noopener noreferrer">{t('fields.viewAll')}</a>
		{/if}
		{#if allowCreate}
			<button
				type="button"
				class="jf-create"
				title={checkingActions ? 'Comprobando permisos…' : canCreateTarget ? 'Crear documento relacionado' : 'Sin permiso para crear documentos relacionados'}
				disabled={checkingActions || !canCreateTarget || !openFormDrawer}
				onclick={openCreate}
			>
				Nuevo {resolveConfiguredLabel(field.joinTypeLabel, translation.i18n.language, translation.i18n.fallbackLanguage, 'relacionado')}
			</button>
		{/if}
	</div>
</div>

<style>
	.jf {
		display: grid;
		gap: var(--admin-space-2);
	}

	.jf-empty {
		font-size: 0.85rem;
		color: var(--admin-fg-muted);
		margin: 0;
	}

	.jf-table {
		width: 100%;
		border-collapse: collapse;
		font-size: 0.85rem;
	}

	.jf-table-wrap {
		max-width: 100%;
		overflow-x: auto;
	}

	.jf-table th,
	.jf-table td {
		padding: var(--admin-space-2) var(--admin-space-3);
		text-align: left;
		border: 1px solid var(--theme-elevation-100);
	}

	.jf-table thead th {
		background: var(--theme-elevation-50);
		font-weight: 600;
		white-space: nowrap;
	}

	.jf-order-head, .jf-order-cell { width: 2.75rem; min-width: 2.75rem; max-width: 2.75rem; padding-inline: 0.25rem !important; text-align: center !important; white-space: nowrap; }
	.jf-order-head svg { display: block; width: 1.25rem; height: 1.25rem; margin-inline: auto; }
	.jf-sortable-row .jf-drag-handle { cursor: grab; touch-action: none; }
	.jf-reorder-ok, .jf-reorder-error { margin: 0; font-size: 0.8rem; }
	.jf-reorder-ok { color: var(--admin-accent); }
	.jf-reorder-error { color: var(--theme-error-600); }
	.jf-sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }

	.jf-table tbody tr:nth-child(odd) td {
		background: var(--theme-elevation-0);
	}

	.jf-table tbody tr:nth-child(even) td {
		background: var(--theme-elevation-50);
	}

	.jf-link {
		color: var(--admin-accent);
		text-decoration: none;
	}

	.jf-link:hover {
		text-decoration: underline;
	}

	.jf-first-cell { display: inline-flex; align-items: center; gap: var(--admin-space-2); min-width: 0; }
	.jf-value { display: inline-flex; align-items: center; max-width: 100%; overflow-wrap: anywhere; }
	.jf-edit { display: inline-grid; place-items: center; flex: 0 0 auto; width: 1.65rem; height: 1.65rem; padding: 0; border: 0; border-radius: var(--admin-radius-sm); background: transparent; color: var(--admin-fg); cursor: pointer; }
	.jf-edit:hover:not(:disabled) { background: rgb(0 0 0 / 8%); }
	.jf-edit:focus-visible { outline: 2px solid var(--admin-accent); outline-offset: 1px; }
	.jf-edit svg { width: 0.9rem; height: 0.9rem; fill: none; stroke: currentColor; stroke-linecap: round; stroke-linejoin: round; stroke-width: 1.5; }
	.jf-edit:disabled { opacity: 0.5; cursor: not-allowed; }

	.jf-footer {
		display: flex;
		align-items: center;
		gap: var(--admin-space-3);
		font-size: 0.85rem;
		color: var(--admin-fg-muted);
	}

	.jf-create {
		margin-left: auto;
		padding: var(--admin-space-2) var(--admin-space-3);
		border: 0;
		background: transparent;
		font: inherit;
		font-weight: 600;
		color: var(--admin-accent);
		cursor: pointer;
	}

	.jf-create:hover {
		text-decoration: underline;
	}

	.jf-create:disabled { opacity: 0.5; cursor: not-allowed; text-decoration: none; }
</style>
