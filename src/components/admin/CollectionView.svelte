<script lang="ts">
	import { onMount } from 'svelte';
	import ColumnsPanel from './ColumnsPanel.svelte';
	import { columnsKey } from '../../lib/preferences';

	type FieldType = 'text' | 'textarea' | 'slug' | 'upload' | 'checkbox' | 'number' | 'date' | 'relationship';

	interface FieldMeta {
		name: string;
		label: string;
		type: FieldType;
		relationTo?: string;
		hasMany?: boolean;
	}

	interface ColumnDef {
		name: string;
		label: string;
		visible: boolean;
	}

	interface ColumnPrefs {
		visible: string[];
	}

	let {
		slug,
		label,
		fields = [],
		defaultColumns = [],
		relatedUseAsTitle = {},
		initialDocs = [],
		initialTotalDocs = 0,
		initialTotalPages = 1,
		initialHasPrevPage = false,
		initialHasNextPage = false,
		initialPage = 1,
		initialSearch = '',
		initialColumns = null,
		canCreate = true,
	}: {
		slug: string;
		label: string;
		fields: FieldMeta[];
		defaultColumns: string[];
		relatedUseAsTitle?: Record<string, string>;
		initialDocs?: Record<string, unknown>[];
		initialTotalDocs?: number;
		initialTotalPages?: number;
		initialHasPrevPage?: boolean;
		initialHasNextPage?: boolean;
		initialPage?: number;
		initialSearch?: string;
		initialColumns?: ColumnPrefs | null;
		canCreate?: boolean;
	} = $props();

	const LIMIT = 10;

	function buildAllColumns(): ColumnDef[] {
		return [
			{ name: 'id', label: 'ID', visible: false },
			...fields.map((f) => ({ name: f.name, label: f.label, visible: false })),
			{ name: 'createdAt', label: 'Creado', visible: false },
			{ name: 'updatedAt', label: 'Actualizado', visible: false },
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

	let columnOrder = $state<ColumnDef[]>(columnsFromPrefs(initialColumnsValue()));
	let columnsPanelOpen = $state(false);
	let items = $state<Record<string, unknown>[]>(initialItemsValue());
	let page = $state(initialPageValue());
	let totalPages = $state(initialTotalPagesValue());
	let totalDocs = $state(initialTotalDocsValue());
	let hasPrevPage = $state(initialHasPrevPageValue());
	let hasNextPage = $state(initialHasNextPageValue());
	let loading = $state(false);
	let error = $state('');
	let message = $state('');
	let selectedIds = $state<string[]>([]);
	let searchDraft = $state(initialSearchValue());
	let searchTerm = $state(initialSearchValue());
	let searchTimer: ReturnType<typeof setTimeout> | null = null;

	const visibleColumns = $derived(columnOrder.filter((c) => c.visible));
	const allSelected = $derived(items.length > 0 && selectedIds.length === items.length);
	const pagingStart = $derived(totalDocs === 0 ? 0 : (page - 1) * LIMIT + 1);
	const pagingEnd = $derived(Math.min(page * LIMIT, totalDocs));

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

	function resetMessages() {
		message = '';
		error = '';
	}

	function persistColumns() {
		const visible = columnOrder.filter((c) => c.visible).map((c) => c.name);
		fetch('/api/admin/preferences', {
			method: 'PUT',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ key: columnsKey(slug), value: { visible } }),
		}).catch(() => {
			// sin persistencia si la petición falla; el estado visual no cambia
		});
	}

	function toggleColumn(name: string) {
		const col = columnOrder.find((c) => c.name === name);
		if (!col) return;
		if (col.visible && columnOrder.filter((c) => c.visible).length === 1) {
			message = 'Debe quedar al menos una columna visible';
			return;
		}
		col.visible = !col.visible;
		persistColumns();
	}

	function moveColumn(index: number, delta: number) {
		const target = index + delta;
		if (target < 0 || target >= columnOrder.length) return;
		const next = [...columnOrder];
		[next[index], next[target]] = [next[target], next[index]];
		columnOrder = next;
		persistColumns();
	}

	function reorderColumns(next: ColumnDef[]) {
		columnOrder = next;
		persistColumns();
	}

	function updateUrl() {
		try {
			const url = new URL(window.location.href);
			if (page <= 1) {
				url.searchParams.delete('page');
			} else {
				url.searchParams.set('page', String(page));
			}
			if (searchTerm === '') {
				url.searchParams.delete('search');
			} else {
				url.searchParams.set('search', searchTerm);
			}
			history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
		} catch {
			// noop
		}
	}

	async function load() {
		resetMessages();
		loading = true;
		try {
			const params = new URLSearchParams({ page: String(page), limit: String(LIMIT) });
			if (searchTerm !== '') params.set('search', searchTerm);
			const res = await fetch(`/api/${slug}?${params.toString()}`);
			if (!res.ok) throw new Error(`HTTP ${res.status}`);
			const data = (await res.json()) as {
				docs: Record<string, unknown>[];
				totalDocs?: number;
				totalPages?: number;
				hasPrevPage?: boolean;
				hasNextPage?: boolean;
			};
			items = data.docs ?? [];
			totalDocs = data.totalDocs ?? items.length;
			totalPages = data.totalPages ?? Math.max(1, Math.ceil(totalDocs / LIMIT));
			hasPrevPage = data.hasPrevPage ?? page > 1;
			hasNextPage = data.hasNextPage ?? page < totalPages;

			const maxPage = Math.max(1, totalPages);
			if (page > maxPage) {
				page = maxPage;
				updateUrl();
				loading = false;
				await load();
				return;
			}
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
		} finally {
			loading = false;
		}
	}

	async function goToPage(p: number) {
		if (p < 1 || p === page) return;
		const hadSelection = selectedIds.length > 0;
		page = p;
		updateUrl();
		selectedIds = [];
		await load();
		if (hadSelection) message = 'Selección limpiada al cambiar de página';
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
		resetMessages();
		try {
			const res = await fetch(`/api/${slug}/${String(id)}/duplicate`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
			});
			if (!res.ok) {
				const data = await res.json().catch(() => null);
				throw new Error(data?.errors?.[0]?.message ?? data?.error ?? `HTTP ${res.status}`);
			}
			message = 'Documento duplicado';
			await load();
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
		}
	}

	async function removeOne(id: unknown) {
		if (!confirm('¿Eliminar este documento?')) return;
		resetMessages();
		try {
			const res = await fetch(`/api/${slug}/${String(id)}`, {
				method: 'DELETE',
				headers: { 'Content-Type': 'application/json' },
			});
			if (!res.ok) {
				const data = await res.json().catch(() => null);
				throw new Error(data?.errors?.[0]?.message ?? data?.error ?? `HTTP ${res.status}`);
			}
			message = 'Documento eliminado';
			await load();
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
		}
	}

	async function deleteSelected() {
		const ids = selectedIds;
		if (ids.length === 0) return;
		if (!confirm(`¿Eliminar ${ids.length} documento(s)?`)) return;
		resetMessages();
		try {
			const qs = ids.map((id) => `where[id][in]=${encodeURIComponent(id)}`).join('&');
			const res = await fetch(`/api/${slug}?${qs}`, {
				method: 'DELETE',
				headers: { 'Content-Type': 'application/json' },
			});
			if (!res.ok) {
				const data = await res.json().catch(() => null);
				throw new Error(data?.errors?.[0]?.message ?? data?.error ?? `HTTP ${res.status}`);
			}
			const data = await res.json();
			selectedIds = [];
			if (data.errors?.length) {
				error = data.errors.join('; ');
			} else {
				message = `${ids.length} documento(s) eliminado(s)`;
			}
			await load();
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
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

	function formatDate(value: unknown): string {
		const d = value instanceof Date ? value : new Date(String(value));
		if (Number.isNaN(d.getTime())) return '';
		return d.toLocaleString();
	}

	function renderRelation(field: FieldMeta, raw: unknown): string {
		const useAsTitle = field.relationTo ? relatedUseAsTitle[field.relationTo] : undefined;
		const describe = (ref: unknown): string => {
			if (ref !== null && typeof ref === 'object') {
				const obj = ref as Record<string, unknown>;
				if (useAsTitle) {
					const t = obj[useAsTitle];
					if (t !== undefined && t !== null && t !== '') return String(t);
				}
				if (obj.id !== undefined) return String(obj.id);
			}
			if (ref === null || ref === undefined) return '';
			return String(ref);
		};
		if (Array.isArray(raw)) return raw.map(describe).filter(Boolean).join(', ');
		return describe(raw);
	}

	function renderCell(name: string, item: Record<string, unknown>): string {
		if (name === 'id') return String(item.id ?? '');
		if (name === 'createdAt' || name === 'updatedAt') return formatDate(item[name]);
		const field = cellField(name);
		if (!field) return '';
		const raw = item[name];
		if (raw === null || raw === undefined) return '';
		switch (field.type) {
			case 'checkbox':
				return raw ? '✓' : '✗';
			case 'date':
				return formatDate(raw);
			case 'relationship':
				return renderRelation(field, raw);
			case 'point':
				return Array.isArray(raw) && raw.length === 2 ? `${raw[0]}, ${raw[1]} (lon, lat)` : String(raw);
			default:
				return String(raw);
		}
	}

	onMount(() => {
		updateUrl();
	});
</script>

<section class="admin-collection">
	<div class="admin-collection-header">
		<h1 class="admin-collection-title">{label}</h1>
		<button
			class="admin-collection-columns-button"
			type="button"
			onclick={() => (columnsPanelOpen = !columnsPanelOpen)}
		>
			Columnas
		</button>
		{#if canCreate}
			<a class="admin-collection-create-button" href={`/admin/c/${slug}/create`}>
				Crear
			</a>
		{/if}
	</div>

	{#if columnsPanelOpen}
		<ColumnsPanel
			columns={columnOrder}
			ontoggle={toggleColumn}
			onmove={moveColumn}
			onreorder={reorderColumns}
		/>
	{/if}

	{#if message}<p class="admin-collection-ok">{message}</p>{/if}
	{#if error}<p class="admin-collection-error">Error: {error}</p>{/if}

	<div class="admin-collection-searchbar">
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
				placeholder="Buscar en {label}…"
				aria-label="Buscar en {label}"
			/>
			<button class="admin-collection-search-submit" type="submit">Buscar</button>
		</form>
		{#if searchTerm !== ''}
			<span class="admin-collection-search-chip">
				Filtrando por "{searchTerm}"
				<button type="button" onclick={() => clearSearch()} aria-label="Limpiar búsqueda">
					✕
				</button>
			</span>
		{/if}
	</div>

	{#if selectedIds.length > 0}
		<div class="admin-collection-toolbar">
			<button class="admin-collection-delete-batch" type="button" onclick={deleteSelected}>
				Eliminar seleccionados ({selectedIds.length})
			</button>
		</div>
	{/if}

	<div class="admin-collection-table-wrap">
		<table class="admin-collection-table">
			<thead>
				<tr>
					<th class="admin-collection-th-check">
						<input
							type="checkbox"
							checked={allSelected}
							onchange={() => toggleAll()}
							aria-label="Seleccionar todas las filas visibles"
						/>
					</th>
					{#each visibleColumns as col (col.name)}
						<th class="admin-collection-th">{col.label}</th>
					{/each}
					<th class="admin-collection-th-actions">Acciones</th>
				</tr>
			</thead>
			<tbody>
				{#each items as item (item.id)}
					<tr class="admin-collection-row">
						<td class="admin-collection-td-check">
							<input
								type="checkbox"
								checked={isSelected(item.id)}
								onchange={() => toggleRow(item.id)}
								aria-label="Seleccionar fila"
							/>
						</td>
						{#each visibleColumns as col, idx (col.name)}
							<td class="admin-collection-td">
								{#if idx === 0}
									<a class="admin-collection-cell-link" href={`/admin/c/${slug}/${item.id}`}>
										{renderCell(col.name, item)}
									</a>
								{:else}
									{renderCell(col.name, item)}
								{/if}
							</td>
						{/each}
						<td class="admin-collection-td-actions">
							<button
								class="admin-collection-action"
								type="button"
								onclick={() => duplicate(item.id)}
							>
								Duplicar
							</button>
							<button
								class="admin-collection-action admin-collection-action-danger"
								type="button"
								onclick={() => removeOne(item.id)}
							>
								Eliminar
							</button>
						</td>
					</tr>
{:else}
				{#if !loading}
					<tr>
						<td
							class="admin-collection-empty"
							colspan={visibleColumns.length + 2}
						>
							{#if searchTerm !== ''}
								Sin resultados para "{searchTerm}".
								<button
									class="admin-collection-clear-search"
									type="button"
									onclick={() => clearSearch()}
								>
									Limpiar búsqueda
								</button>
							{:else}
								No hay documentos todavía.
							{/if}
						</td>
					</tr>
				{/if}
			{/each}
			</tbody>
		</table>
	</div>

	{#if totalDocs > 0}
		<div class="admin-collection-pagination">
			<span class="admin-collection-pagination-info">
				Mostrando {pagingStart}–{pagingEnd} de {totalDocs}
			</span>
			<div class="admin-collection-pagination-controls">
				<button
					type="button"
					disabled={!hasPrevPage}
					onclick={() => goToPage(page - 1)}
				>
					« Anterior
				</button>
				{#each pageNumbers as n, idx (idx)}
					<button
						type="button"
						class="admin-collection-page-number"
						class:active={typeof n === 'number' && n === page}
						disabled={typeof n !== 'number'}
						onclick={() => typeof n === 'number' && goToPage(n)}
					>
						{n}
					</button>
				{/each}
				<button
					type="button"
					disabled={!hasNextPage}
					onclick={() => goToPage(page + 1)}
				>
					Siguiente »
				</button>
			</div>
		</div>
	{/if}
</section>

<style>
	.admin-collection-header {
		display: flex;
		align-items: center;
		gap: var(--admin-space-3);
	}

	.admin-collection-title {
		margin: 0 0 var(--admin-space-3);
		font-size: 1.5rem;
	}

	.admin-collection-columns-button {
		margin-inline-start: auto;
		padding: var(--admin-space-1) var(--admin-space-3);
		border: 1px solid var(--admin-border);
		border-radius: var(--admin-radius-sm);
		background: var(--admin-bg);
		color: var(--admin-fg);
		font-size: 0.85rem;
		cursor: pointer;
	}

	.admin-collection-columns-button:hover {
		border-color: var(--admin-accent);
		color: var(--admin-accent);
	}

	.admin-collection-create-button {
		padding: var(--admin-space-2) var(--admin-space-3);
		border: none;
		border-radius: var(--admin-radius-sm);
		background: var(--admin-accent);
		color: var(--admin-accent-fg);
		font-weight: 600;
		text-decoration: none;
		cursor: pointer;
	}

	.admin-collection-create-button:hover {
		filter: brightness(1.08);
	}

	.admin-collection-searchbar {
		display: flex;
		align-items: center;
		gap: var(--admin-space-2);
		margin-block-end: var(--admin-space-3);
	}

	.admin-collection-search {
		display: flex;
		gap: var(--admin-space-2);
		max-width: 40rem;
	}

	.admin-collection-search-input {
		flex: 1;
		padding: var(--admin-space-2);
		border: 1px solid var(--admin-border);
		border-radius: var(--admin-radius-sm);
		background: var(--admin-bg);
		color: var(--admin-fg);
	}

	.admin-collection-search-input:focus {
		outline: none;
		border-color: var(--admin-accent);
	}

	.admin-collection-search-submit {
		padding: var(--admin-space-2) var(--admin-space-3);
		border: 1px solid var(--admin-border);
		border-radius: var(--admin-radius-sm);
		background: var(--admin-bg);
		color: var(--admin-fg);
		font-size: 0.85rem;
		cursor: pointer;
	}

	.admin-collection-search-submit:hover {
		border-color: var(--admin-accent);
		color: var(--admin-accent);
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

	.admin-collection-ok {
		margin-block: var(--admin-space-2);
		color: var(--admin-accent);
	}

	.admin-collection-error {
		margin-block: var(--admin-space-2);
		color: #cf222e;
	}

	.admin-collection-toolbar {
		display: flex;
		gap: var(--admin-space-2);
		margin-block-end: var(--admin-space-2);
	}

	.admin-collection-delete-batch {
		padding: var(--admin-space-1) var(--admin-space-3);
		border: 1px solid #cf222e;
		border-radius: var(--admin-radius-sm);
		background: #fff;
		color: #cf222e;
		font-size: 0.85rem;
		cursor: pointer;
	}

	.admin-collection-delete-batch:hover {
		background: #cf222e;
		color: #fff;
	}

	.admin-collection-table-wrap {
		overflow-x: auto;
		margin-block-end: var(--admin-space-3);
		border: 1px solid var(--admin-border);
		border-radius: var(--admin-radius-md);
	}

	.admin-collection-table {
		width: 100%;
		border-collapse: collapse;
		font-size: 0.9rem;
	}

	.admin-collection-table thead {
		background: var(--admin-bg-subtle);
	}

	.admin-collection-table th,
	.admin-collection-table td {
		padding: var(--admin-space-2) var(--admin-space-3);
		text-align: left;
		border-bottom: 1px solid var(--admin-border);
		white-space: nowrap;
	}

	.admin-collection-th-check,
	.admin-collection-td-check {
		width: 2.5rem;
		text-align: center;
	}

	.admin-collection-th-actions,
	.admin-collection-td-actions {
		white-space: nowrap;
	}

	.admin-collection-td {
		max-width: 24rem;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.admin-collection-cell-link {
		color: var(--admin-accent);
		text-decoration: none;
	}

	.admin-collection-cell-link:hover {
		text-decoration: underline;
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
		border-color: #cf222e;
		color: #cf222e;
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
	}

	.admin-collection-pagination-info {
		font-size: 0.85rem;
		color: var(--admin-fg-muted);
	}

	.admin-collection-pagination-controls {
		display: flex;
		gap: var(--admin-space-1);
	}

	.admin-collection-pagination-controls button {
		min-width: 2rem;
		padding: var(--admin-space-1) var(--admin-space-2);
		border: 1px solid var(--admin-border);
		border-radius: var(--admin-radius-sm);
		background: var(--admin-bg);
		color: var(--admin-fg);
		font-size: 0.85rem;
		cursor: pointer;
	}

	.admin-collection-pagination-controls button:hover:not(:disabled) {
		border-color: var(--admin-accent);
		color: var(--admin-accent);
	}

	.admin-collection-pagination-controls button:disabled {
		opacity: 0.4;
		cursor: default;
	}

	.admin-collection-page-number.active {
		border-color: var(--admin-accent);
		background: var(--admin-accent);
		color: var(--admin-accent-fg);
		font-weight: 600;
	}
</style>