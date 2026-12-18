<script lang="ts">
	import { untrack } from 'svelte';
	import { NodeViewWrapper } from '@flexicms/richtext';
	import type { NodeViewProps } from '@tiptap/core';
	import type { FormBlocksMeta, FormFieldMeta } from '@flexicms/core/admin/form-meta';
	import { isFieldDisabled, isFieldRenderable } from '@flexicms/core/admin/field-access';
	import { validateFieldMeta, type CollectErrorsArgs } from '@flexicms/core/admin/field-form';
	import { resolveConfiguredLabel } from '@flexicms/core/flexi/labels';
	import FieldRenderer from '../../../FieldRenderer.svelte';
	import { getTranslation } from '../../../../../svelte-i18n.svelte';
	import { isBlockCollapsed, setBlockCollapsed } from './block-collapsed';

	interface Props extends NodeViewProps {}

	let { node, extension, editor, selected, updateAttributes, deleteNode, getPos }: Props = $props();

	const translation = getTranslation();
	const { t } = translation;

	// Los bloques y el mode viajan en `options` de la extensión: dentro de un
	// NodeView no hay context del DocForm (se monta con el suyo propio).
	const blocks = $derived<FormBlocksMeta[]>(
		(extension.options as { blocks?: FormBlocksMeta[] }).blocks ?? [],
	);
	const mode = $derived.by(() => ((extension.options as { mode?: 'create' | 'edit' }).mode === 'create' ? 'create' : 'edit'));
	const fieldPath = $derived((extension.options as { path?: string }).path ?? '');

	const attrs = $derived(node.attrs as Record<string, unknown>);
	const block = $derived(blocks.find((b) => b.slug === String(attrs.blockType ?? '')));
	const disabled = $derived(!editor.isEditable);

	const blockLabel = $derived(
		block
			? resolveConfiguredLabel(
					block.label,
					translation.i18n.language,
					translation.i18n.fallbackLanguage,
					block.slug,
				)
			: String(attrs.blockType ?? 'bloque'),
	);

	/** Posición del nodo en el doc: base estable para paths de campos y errores. */
	const pos = $derived.by(() => {
		const p = getPos();
		return typeof p === 'number' ? p : 0;
	});

	let errors = $state<Record<string, string>>({});

	/**
	 * Plegado por nodo (paridad con `BlockEditor`): es estado de la vista, no del
	 * documento — no viaja en `attrs` ni dispara `getJSON()`/PATCH. Se restaura
	 * del mapa compartido al montar el NodeView (mover un bloque lo recrea). Si el
	 * nodo prop cambia sin recrear el NodeView (`updateAttributes` crea un Node
	 * nuevo al editar un campo o el `blockName`), se conserva el estado y se
	 * re-registra para el nodo nuevo, limpiando la clave vieja.
	 */
	let collapsed = $state(untrack(() => isBlockCollapsed(node)));
	let currentNode = untrack(() => node);

	$effect(() => {
		if (node !== currentNode) {
			const previous = currentNode;
			currentNode = node;
			setBlockCollapsed(previous, false);
		}
		setBlockCollapsed(node, collapsed);
	});

	const validationArgs = $derived<CollectErrorsArgs>({
		mode,
		id: undefined,
		root: {},
		event: 'onChange',
	});

	/**
	 * Un campo del bloque escribe en `attrs` del nodo (no en el draft del DocForm:
	 * el bloque vive dentro del documento richText). `updateAttributes` dispara
	 * `onUpdate` → `getJSON()`, que es el camino por el que todo el documento se
	 * persiste, igual que el resto del editor.
	 */
	function handleFieldInput(nestedPath: string, nested: FormFieldMeta, value: unknown) {
		const fieldName = nestedPath.split('.').pop() ?? nested.name;
		updateAttributes({ [fieldName]: value });
		errors[nestedPath] = validateFieldMeta(nested, value, nestedPath, validationArgs, attrs) ?? '';
	}

	function setBlockName(value: string) {
		updateAttributes({ blockName: value });
	}
</script>

<NodeViewWrapper as="div">
	<div class="rtf-block" data-selected={selected} data-collapsed={collapsed}>
		<div class="rtf-block-head" data-drag-handle title={t('fields.dragToReorder')}>
			<button
				type="button"
				class="rtf-block-btn rtf-block-toggle"
				aria-label={collapsed ? t('fields.expand') : t('fields.collapse')}
				aria-expanded={!collapsed}
				onclick={() => (collapsed = !collapsed)}
			>{collapsed ? '▸' : '▾'}</button>
			<span class="rtf-block-title">{blockLabel}</span>
			{#if block && !block.disableBlockName}
				<input
					class="rtf-block-name"
					type="text"
					value={String(attrs.blockName ?? '')}
					placeholder={t('fields.blockName')}
					{disabled}
					oninput={(e) => setBlockName((e.currentTarget as HTMLInputElement).value)}
				/>
			{/if}
			<span class="rtf-block-tools">
				<button
					type="button"
					class="rtf-block-btn rtf-block-btn-danger"
					aria-label={t('fields.delete')}
					{disabled}
					onclick={() => deleteNode()}
				>✕</button>
			</span>
		</div>
		{#if !collapsed}
			<div class="rtf-block-body">
				{#each block?.fields ?? [] as nested, bi (nested.name || `rtf-block-${bi}`)}
					{#if isFieldRenderable(nested, mode)}
						<FieldRenderer
							field={nested}
							path={`${fieldPath ? `${fieldPath}.` : ''}block.${pos}.${nested.name ?? ''}`}
							value={nested.name ? attrs[nested.name] : undefined}
							data={{}}
							sibling={attrs}
							errors={errors}
							{mode}
							disabled={isFieldDisabled(nested, mode, disabled)}
							oninput={(nestedPath, nestedValue) => handleFieldInput(nestedPath, nested, nestedValue)}
						/>
					{/if}
				{/each}
			</div>
		{/if}
	</div>
</NodeViewWrapper>

<style>
	.rtf-block {
		display: grid;
		gap: var(--admin-space-2);
		margin: var(--admin-space-2) 0;
		padding: var(--admin-space-2);
		border: 1px solid var(--admin-border);
		border-radius: var(--admin-radius-sm);
		background: var(--admin-bg);
	}

	.rtf-block[data-selected='true'] {
		border-color: var(--admin-accent);
	}

	.rtf-block-head {
		display: flex;
		align-items: center;
		gap: var(--admin-space-2);
		cursor: grab;
	}

	.rtf-block-title {
		font-weight: 600;
		font-size: 0.9rem;
	}

	.rtf-block-tools {
		margin-inline-start: auto;
		display: flex;
		gap: var(--admin-space-1);
	}

	.rtf-block-btn {
		border: 1px solid var(--admin-border);
		border-radius: var(--admin-radius-sm);
		background: var(--admin-bg);
		color: var(--admin-fg);
		width: 1.6rem;
		height: 1.6rem;
		line-height: 1;
		cursor: pointer;
	}

	.rtf-block-btn-danger {
		border-color: var(--theme-error-600);
		color: var(--theme-error-600);
	}

	.rtf-block-toggle {
		flex: 0 0 auto;
		cursor: pointer;
	}

	.rtf-block-btn:disabled {
		opacity: 0.4;
		cursor: not-allowed;
	}

	.rtf-block-name {
		flex: 1 1 auto;
		field-sizing: content;
		min-width: 10ch;
		max-width: 20rem;
		padding: 0.15rem var(--admin-space-2);
		font-size: 0.9rem;
		border: 1px solid var(--admin-border);
		border-radius: var(--admin-radius-sm);
		background: var(--admin-bg);
		color: var(--admin-fg);
	}

	.rtf-block-name:focus {
		outline: none;
		border-color: var(--admin-accent);
	}

	.rtf-block-body {
		display: grid;
		gap: var(--admin-space-2);
		padding-inline-start: var(--admin-space-4);
		border-inline-start: 2px solid var(--admin-border);
	}
</style>
