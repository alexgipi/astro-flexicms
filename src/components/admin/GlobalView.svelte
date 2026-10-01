<script lang="ts">
	import { onMount, setContext } from 'svelte';
	import {
		collectErrors,
		effectiveFields,
		formatDraftValue,
		serializeDraftValue,
		type DraftFmt,
	} from '../../lib/admin/field-form';
	import { isSerializedFieldFunction, rehydrateFieldFunction } from '../../lib/flexi/field-functions';
	import type { FormFieldMeta } from '../../lib/admin/form-meta';
	import { isFieldDisabled, isFieldRenderable } from '../../lib/admin/field-access';
	import FieldRenderer from './FieldRenderer.svelte';

	let {
		slug,
		label,
		fields = [],
		initial = null,
	}: {
		slug: string;
		label: string;
		fields: FormFieldMeta[];
		initial?: Record<string, unknown> | null;
	} = $props();

	setContext('flexicms:ownerGlobal', () => slug);

	const fmt: DraftFmt = {
		stringify: stringifyDefault,
		resolveDefault: resolveDefaultValue,
	};

	function stringifyDefault(def: unknown): string {
		if (def === null || def === undefined) return '';
		if (typeof def === 'string') return def;
		try {
			return JSON.stringify(def, null, 2);
		} catch {
			return String(def);
		}
	}

	function resolveDefaultValue(def: unknown): string {
		const value = isSerializedFieldFunction(def)
			? (rehydrateFieldFunction<() => unknown>(def)?.() ?? null)
			: def;
		return stringifyDefault(value);
	}

	function formatDraft(source: Record<string, unknown>): Record<string, unknown> {
		const d: Record<string, unknown> = {};
		for (const field of effectiveFields(fields)) {
			d[field.name] = formatDraftValue(field, source[field.name], 'edit', fmt, true);
		}
		return d;
	}

	let doc = $state<Record<string, unknown>>(initial ?? {});
	let draft = $state<Record<string, unknown>>(formatDraft(doc));
	let error = $state('');
	let message = $state('');
	let fieldErrors = $state<Record<string, string>>({});

	function initDraft() {
		draft = formatDraft(doc);
	}

	function resetMessage() {
		message = '';
	}

	async function load() {
		resetMessage();
		try {
			const res = await fetch(`/api/globals/${slug}`);
			if (!res.ok) throw new Error(`HTTP ${res.status}`);
			doc = (await res.json()) as Record<string, unknown>;
			error = '';
			initDraft();
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
		}
	}

	async function save() {
		resetMessage();
		const nextErrors = collectErrors(fields, draft, {
			mode: 'edit',
			root: draft,
			event: 'submit',
		});
		fieldErrors = nextErrors;
		if (Object.keys(nextErrors).length > 0) {
			error = 'Corrige los errores marcados en el formulario.';
			return;
		}
		const body: Record<string, unknown> = {};
		for (const field of effectiveFields(fields)) {
			body[field.name] = serializeDraftValue(field, draft[field.name]);
		}
		try {
			const res = await fetch(`/api/globals/${slug}`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(body),
			});
			if (!res.ok) {
				let msg = `HTTP ${res.status}`;
				try {
					const errBody: unknown = await res.json();
					if (errBody && typeof errBody === 'object') {
						const record = errBody as Record<string, unknown>;
						const first = Array.isArray(record.errors)
							? (record.errors[0] as Record<string, unknown> | undefined)
							: undefined;
						if (first && typeof first.message === 'string') msg = first.message;
						else if (typeof record.error === 'string') msg = record.error;
					}
				} catch {
					// si el body no es JSON, quedamos con el mensaje HTTP
				}
				throw new Error(msg);
			}
			doc = (await res.json()) as Record<string, unknown>;
			initDraft();
			message = 'Guardado';
			error = '';
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
		}
	}

	onMount(() => {
		if (!initial) load();
	});
</script>

<section class="admin-global">
	<h1 class="admin-global-title">{label}</h1>

	<form
		novalidate
		class="admin-global-form"
		onsubmit={(e) => {
			e.preventDefault();
			save();
		}}
	>
		{#each fields as field, i (field.name || `layout-frame-${i}`)}
			{#if isFieldRenderable(field, 'edit')}
				<FieldRenderer
					field={field}
					path={field.name}
					value={draft[field.name]}
					initialValue={doc[field.name]}
					data={draft}
					sibling={draft}
					errors={fieldErrors}
					mode="edit"
					disabled={isFieldDisabled(field, 'edit')}
					oninput={(path, value) => {
						draft[path] = value;
					}}
				/>
			{/if}
		{/each}
		<button type="submit">Guardar</button>
	</form>

	{#if error}<p class="admin-global-error">Error: {error}</p>{/if}
	{#if message}<p class="admin-global-ok">{message}</p>{/if}
</section>

<style>
	.admin-global-form {
		display: grid;
		gap: var(--admin-space-3);
		max-width: 40rem;
	}

	.admin-global-title {
		margin: 0 0 var(--admin-space-3);
		font-size: 1.5rem;
	}

	.admin-global-form button[type='submit'] {
		justify-self: start;
		padding: var(--admin-space-2) var(--admin-space-3);
		border: none;
		border-radius: var(--admin-radius-sm);
		background: var(--admin-accent);
		color: var(--admin-accent-fg);
		font-weight: 600;
		cursor: pointer;
	}

	.admin-global-form button[type='submit']:hover {
		filter: brightness(1.08);
	}

	.admin-global-error {
		margin-block: var(--admin-space-2);
		color: #cf222e;
	}

	.admin-global-ok {
		margin-block: var(--admin-space-2);
		color: var(--admin-accent);
	}
</style>
