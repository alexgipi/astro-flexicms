<script lang="ts">
	import type { FormFieldMeta } from '../../lib/admin/form-meta';
	import type { OpenFormDrawer } from '../../lib/admin/form-drawer';

	interface JoinValue {
		docs?: unknown[];
		hasNextPage?: boolean;
		totalDocs?: number;
	}

	interface Column {
		name: string;
		label: string;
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
	const docs = $derived(Array.isArray(join.docs) ? join.docs : []);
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
		try {
			const url = `/api/${encodeURIComponent(parentCollection)}/${encodeURIComponent(parentID)}${draftsEnabled ? '?draft=true' : ''}`;
			const response = await fetch(url);
			if (!response.ok) return;
			const parent = await response.json() as Record<string, unknown> | null;
			if (!parent) return;
			let refreshedValue = nestedValue(parent, path);
			const updatedId = updatedDoc?.id;
			const joinValue = refreshedValue && typeof refreshedValue === 'object' && !Array.isArray(refreshedValue)
				? refreshedValue as JoinValue
				: undefined;
			if (joinValue && Array.isArray(joinValue.docs) && updatedId !== undefined && updatedId !== null) {
				const docResponse = await fetch(`/api/${encodeURIComponent(target)}/${encodeURIComponent(String(updatedId))}?draft=true&depth=1`);
				if (docResponse.ok) {
					const freshest = await docResponse.json() as Record<string, unknown> | null;
					if (freshest) {
						const rows = joinValue.docs.map((row) => {
							if (!row || typeof row !== 'object' || Array.isArray(row)) return row;
						return String((row as Record<string, unknown>).id ?? '') === String(updatedId)
							? { ...(row as Record<string, unknown>), ...freshest }
							: row;
					});
						refreshedValue = { ...joinValue, docs: rows };
					}
				}
			}
			onJoinRefresh?.(path, refreshedValue);
		} catch {
			// El formulario conserva la tabla actual si no se puede refrescar el Join.
		}
	}

	function openEdit(doc: Record<string, unknown>, event: MouseEvent) {
		const id = doc.id;
		if (disabled || !openFormDrawer || id === undefined || id === null || !editableIds.includes(String(id))) return;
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
				onSaved: refreshJoin,
				onDeleted: () => refreshJoin(),
				onDuplicated: refreshJoin,
			},
		});
	}

	function openCreate(event: MouseEvent) {
		if (disabled || !openFormDrawer || !allowCreate || !canCreateTarget) return;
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
			callbacks: { onCreated: refreshJoin },
		});
	}

	function formatDate(value: unknown): string {
		const d = value instanceof Date ? value : new Date(String(value));
		if (Number.isNaN(d.getTime())) return '';
		return d.toLocaleString();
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
	{#if docs.length === 0}
		<p class="jf-empty">Sin resultados</p>
	{:else}
		<div class="jf-table-wrap">
			<table class="jf-table">
				<thead>
					<tr>
						{#each columns as col (col.name)}
							<th>{col.label}</th>
						{/each}
					</tr>
				</thead>
				<tbody>
					{#each docs as doc (String((doc as Record<string, unknown>).id ?? JSON.stringify(doc)))}
						<tr>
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
			<a class="jf-link" href={`/admin/c/${target}`} target="_blank" rel="noopener noreferrer">Ver todos</a>
		{/if}
		{#if allowCreate}
			<button
				type="button"
				class="jf-create"
				title={checkingActions ? 'Comprobando permisos…' : canCreateTarget ? 'Crear documento relacionado' : 'Sin permiso para crear documentos relacionados'}
				disabled={checkingActions || !canCreateTarget || !openFormDrawer}
				onclick={openCreate}
			>
				Nuevo {field.joinTypeLabel ?? 'relacionado'}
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
		border: 1px solid #ebebeb;
		vertical-align: top;
	}

	.jf-table thead th {
		background: #f5f5f5;
		font-weight: 600;
		white-space: nowrap;
	}

	.jf-table tbody tr:nth-child(odd) td {
		background: #fff;
	}

	.jf-table tbody tr:nth-child(even) td {
		background: #f5f5f5;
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
