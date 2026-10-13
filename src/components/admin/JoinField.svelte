<script lang="ts">
	import type { FormFieldMeta } from '../../lib/admin/form-meta';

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
		disabled = false,
	}: {
		field: FormFieldMeta;
		value: unknown;
		mode: 'create' | 'edit';
		path: string;
		parentCollection: string;
		parentId?: unknown;
		disabled?: boolean;
	} = $props();

	const join = $derived((value && typeof value === 'object' && !Array.isArray(value) ? value : {}) as JoinValue);
	const docs = $derived(Array.isArray(join.docs) ? join.docs : []);
	const columns = $derived(
		Array.isArray(field.joinColumns) && field.joinColumns.length > 0
			? (field.joinColumns as Column[])
			: [{ name: 'id', label: 'ID' }],
	);
	const showTypes = $derived(!(field.disableRowTypes === true) && field.joinTypeLabel !== undefined);
	const target = $derived(field.relationTo ?? '');
	const parentID = $derived(
		typeof parentId === 'string' || typeof parentId === 'number' ? String(parentId) : '',
	);
	const allowCreate = $derived(
		mode === 'edit' && field.allowCreate !== false && target !== '' && parentCollection !== '' && parentID !== '',
	);
	const createHref = $derived.by(() => {
		const query = new URLSearchParams({
			joinField: path,
			joinParentCollection: parentCollection,
			joinParentId: parentID,
		});
		return `/admin/c/${target}/create?${query.toString()}`;
	});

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
		<table class="jf-table">
			<thead>
				<tr>
					{#if showTypes}
						<th>Type</th>
					{/if}
					{#each columns as col (col.name)}
						<th>{col.label}</th>
					{/each}
				</tr>
			</thead>
			<tbody>
				{#each docs as doc (String((doc as Record<string, unknown>).id ?? JSON.stringify(doc)))}
					<tr>
						{#if showTypes}
							<td class="jf-type">{field.joinTypeLabel}</td>
						{/if}
{#each columns as col, idx (col.name)}
						<td>
							{#if idx === 0}
								<a
									class="jf-link"
									href={`/admin/c/${target}/${String((doc as Record<string, unknown>).id ?? '')}`}
									target="_blank"
									rel="noopener noreferrer"
								>
									{cellText((doc as Record<string, unknown>)[col.name], col)}
								</a>
							{:else}
								{cellText((doc as Record<string, unknown>)[col.name], col)}
							{/if}
						</td>
					{/each}
					</tr>
				{/each}
			</tbody>
		</table>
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
			<a
				class="jf-create"
				href={createHref}
				target="_blank"
				rel="noopener noreferrer"
			>
				Nuevo {field.joinTypeLabel ?? 'relacionado'}
			</a>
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

	.jf-table th {
		text-align: left;
		font-weight: 600;
		padding: var(--admin-space-2) var(--admin-space-3);
		border-bottom: 1px solid var(--admin-border);
		white-space: nowrap;
	}

	.jf-table td {
		padding: var(--admin-space-2) var(--admin-space-3);
		border-bottom: 1px solid var(--admin-border);
		vertical-align: top;
	}

	.jf-type {
		font-weight: 600;
		color: var(--admin-fg-muted);
		white-space: nowrap;
	}

	.jf-link {
		color: var(--admin-accent);
		text-decoration: none;
	}

	.jf-link:hover {
		text-decoration: underline;
	}

	.jf-footer {
		display: flex;
		align-items: center;
		gap: var(--admin-space-3);
		font-size: 0.85rem;
		color: var(--admin-fg-muted);
	}

	.jf-create {
		margin-left: auto;
		font-weight: 600;
		color: var(--admin-accent);
		text-decoration: none;
	}

	.jf-create:hover {
		text-decoration: underline;
	}
</style>
