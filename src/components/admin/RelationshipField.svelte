<script lang="ts">
	import { untrack } from 'svelte';
	import type { FormFieldMeta } from '../../lib/admin/form-meta';

	interface Target {
		slug: string;
		label: string;
	}

	interface RelationshipRef {
		relationTo: string;
		id: string;
	}

	interface OptionsResponse {
		targets: Target[];
		docs: Record<string, unknown>[];
		selectedDocs: Array<{ relationTo: string; doc: Record<string, unknown> }>;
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
		oninput,
	}: Props = $props();

	let targets = $state<Target[]>([]);
	let docs = $state<Record<string, unknown>[]>([]);
	let hydratedDocs = $state<Record<string, Record<string, unknown>>>({});
	let hydrationAttempted = $state<Record<string, boolean>>({});
	let hydratingRefs = $state<Record<string, boolean>>({});
	let activeTarget = $state('');
	let search = $state('');
	let modalOpen = $state(false);
	let loading = $state(false);
	let error = $state('');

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
		if (!hasMany) modalOpen = false;
	}

	function remove(index: number) {
		emitRefs(selected.filter((_, selectedIndex) => selectedIndex !== index));
	}

	function move(index: number, direction: -1 | 1) {
		const nextIndex = index + direction;
		if (nextIndex < 0 || nextIndex >= selected.length) return;
		const next = [...selected];
		const [item] = next.splice(index, 1);
		next.splice(nextIndex, 0, item);
		emitRefs(next);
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

	function selectedTitle(ref: RelationshipRef): string {
		const key = refKey(ref);
		const title = docTitle(selectedDoc(ref), '', ref.relationTo);
		if (title.trim()) return title;
		return hydratingRefs[key] ? 'Cargando…' : ref.id;
	}

	function openPicker() {
		if (disabled) return;
		activeTarget = activeTarget || declaredTargets[0] || '';
		search = '';
		error = '';
		modalOpen = true;
	}

	// Edit forms can intentionally request `depth: 0` (or set `maxDepth: 0`).
	// Hydrate only the selected labels for display; keep the draft as IDs.
	$effect(() => {
		const attemptedSnapshot = untrack(() => hydrationAttempted);
		const loadingSnapshot = untrack(() => hydratingRefs);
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
				for (const item of payload.selectedDocs ?? []) {
					const docId = idFrom(item.doc?.id);
					if (docId) next[`${item.relationTo}:${docId}`] = item.doc;
				}
				hydratedDocs = next;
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
		if (!modalOpen) return;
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
				docs = payload.docs ?? [];
				const nextHydrated: Record<string, Record<string, unknown>> = {};
				for (const item of payload.selectedDocs ?? []) {
					const docId = idFrom(item.doc?.id);
					if (docId) nextHydrated[`${item.relationTo}:${docId}`] = item.doc;
				}
				hydratedDocs = nextHydrated;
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
		if (typeof window === 'undefined' || !modalOpen) return;
		const onKeydown = (event: KeyboardEvent) => {
			if (event.key === 'Escape') modalOpen = false;
		};
		window.addEventListener('keydown', onKeydown);
		return () => window.removeEventListener('keydown', onKeydown);
	});
</script>

<div class="rf">
	{#if selected.length === 0}
		<p class="rf-empty">Sin selección</p>
	{:else}
		<ul class="rf-selected">
			{#each selected as ref, index (`${ref.relationTo}:${ref.id}`)}
				{@const doc = selectedDoc(ref)}
				<li>
					<span class="rf-title">{selectedTitle(ref)}</span>
					{#if polymorphic}<span class="rf-type">{targets.find((item) => item.slug === ref.relationTo)?.label ?? ref.relationTo}</span>{/if}
					{#if hasMany && sortable}
						<button type="button" aria-label="Mover hacia arriba" disabled={disabled || index === 0} onclick={() => move(index, -1)}>↑</button>
						<button type="button" aria-label="Mover hacia abajo" disabled={disabled || index === selected.length - 1} onclick={() => move(index, 1)}>↓</button>
					{/if}
					<button type="button" class="rf-remove" disabled={disabled} aria-label={`Quitar ${selectedTitle(ref)}`} onclick={() => remove(index)}>×</button>
				</li>
			{/each}
		</ul>
	{/if}
	<div class="rf-actions">
		<button type="button" disabled={disabled} onclick={openPicker}>{selected.length ? 'Cambiar selección' : 'Seleccionar'}</button>
		{#if selected.length > 0 && !hasMany}<button type="button" disabled={disabled} onclick={() => emitRefs([])}>Limpiar</button>{/if}
	</div>
	{#if error && !modalOpen}<p class="rf-error" role="alert">{error}</p>{/if}

	{#if modalOpen}
		<div class="rf-layer">
			<button type="button" class="rf-backdrop" aria-label="Cerrar diálogo" onclick={() => (modalOpen = false)}></button>
			<dialog open class="rf-modal" aria-labelledby={`rf-title-${path.replace(/[^a-zA-Z0-9_-]/g, '-')}`}>
				<header class="rf-header">
					<div><p class="rf-eyebrow">{field.label}</p><h2 id={`rf-title-${path.replace(/[^a-zA-Z0-9_-]/g, '-')}`}>Seleccionar documento</h2></div>
					<button type="button" aria-label="Cerrar" onclick={() => (modalOpen = false)}>×</button>
				</header>
				{#if polymorphic}
					<label class="rf-control">Colección destino
						<select bind:value={activeTarget}>
							{#each targets as item (item.slug)}<option value={item.slug}>{item.label}</option>{/each}
						</select>
					</label>
				{/if}
				<label class="rf-control"><span class="sr-only">Buscar documentos</span>
					<input type="search" bind:value={search} placeholder="Buscar…" />
				</label>
				{#if error}<p class="rf-error" role="alert">{error}</p>{/if}
				{#if loading}<p class="rf-muted">Cargando…</p>
				{:else if docs.length === 0}<p class="rf-muted">No se encontraron documentos.</p>
				{:else}
					<ul class="rf-options">
						{#each docs as doc (String(doc.id))}
							{@const docId = idFrom(doc.id) ?? ''}
							{@const ref = { relationTo: target, id: docId }}
							<li>
								<span><strong>{docTitle(doc, docId, target)}</strong><small>{docId}</small></span>
								<button type="button" class:rf-added={isSelected(ref)} onclick={() => selectDoc(doc)}>{isSelected(ref) ? (hasMany ? 'Quitar' : 'Seleccionado') : 'Añadir'}</button>
							</li>
						{/each}
					</ul>
				{/if}
				<footer class="rf-footer"><span>{selected.length} seleccionado(s)</span><button type="button" onclick={() => (modalOpen = false)}>Listo</button></footer>
			</dialog>
		</div>
	{/if}
</div>

<style>
	.rf { display: grid; gap: var(--admin-space-2); }
	.rf-empty, .rf-muted { margin: 0; color: var(--admin-fg-muted); font-size: 0.9rem; }
	.rf-selected, .rf-options { display: grid; gap: var(--admin-space-2); margin: 0; padding: 0; list-style: none; }
	.rf-selected li, .rf-options li { display: flex; align-items: center; gap: var(--admin-space-2); min-width: 0; padding: var(--admin-space-2); border: 1px solid var(--admin-border); border-radius: var(--admin-radius-md, 0.5rem); }
	.rf-title, .rf-options li > span { flex: 1; min-width: 0; }
	.rf-options li > span { display: grid; overflow: hidden; }
	.rf-options small, .rf-type { color: var(--admin-fg-muted); font-size: 0.8rem; }
	.rf-actions { display: flex; gap: var(--admin-space-2); }
	.rf-error { margin: 0; color: var(--admin-danger, #cf222e); font-size: 0.875rem; }
	.rf-layer { position: fixed; z-index: 1000; inset: 0; display: grid; place-items: center; padding: 1rem; }
	.rf-backdrop { position: absolute; inset: 0; width: 100%; height: 100%; border: 0; background: rgb(0 0 0 / 65%); }
	.rf-modal { position: relative; display: grid; gap: var(--admin-space-3); box-sizing: border-box; width: min(48rem, 100%); max-height: min(85vh, 52rem); overflow: auto; padding: var(--admin-space-4); border: 1px solid var(--admin-border); border-radius: var(--admin-radius-md, 0.75rem); background: var(--admin-bg); color: var(--admin-fg); box-shadow: 0 1rem 3rem rgb(0 0 0 / 30%); }
	.rf-header, .rf-footer { display: flex; align-items: center; justify-content: space-between; gap: var(--admin-space-3); }
	.rf-header h2 { margin: 0; font-size: 1.25rem; }
	.rf-eyebrow { margin: 0 0 var(--admin-space-1); color: var(--admin-fg-muted); font-size: 0.8rem; }
	.rf-control { display: grid; gap: var(--admin-space-1); }
	.rf-control input, .rf-control select { box-sizing: border-box; width: 100%; min-height: 2.5rem; padding: var(--admin-space-2); color: var(--admin-fg); background: var(--admin-bg); border: 1px solid var(--admin-border); border-radius: var(--admin-radius-md, 0.5rem); }
	.rf-added { color: var(--admin-danger, #cf222e); }
	.sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }
</style>
