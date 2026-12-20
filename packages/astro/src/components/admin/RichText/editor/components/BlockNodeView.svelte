<script lang="ts">
	import { untrack } from 'svelte';
	import { NodeViewWrapper } from '@flexicms/richtext';
	import type { NodeViewProps } from '@tiptap/core';
	import type { FormBlocksMeta, FormFieldMeta } from '@flexicms/core/admin/form-meta';
	import { isFieldDisabled, isFieldRenderable } from '@flexicms/core/admin/field-access';
	import { validateFieldMeta, type CollectErrorsArgs } from '@flexicms/core/admin/field-form';
	import { resolveConfiguredLabel } from '@flexicms/core/flexi/labels';
	import FieldRenderer from '../../../FieldRenderer.svelte';
	import CollapsibleRow from '../../../CollapsibleRow.svelte';
	import BlockRowHeader from '../../../BlockRowHeader.svelte';
	import RowActionsMenu from '../../../RowActionsMenu.svelte';
	import type { RowMenuItem } from '../../../row-menu';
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

	/** Número ordinal del bloque entre los `flexiBlock` del documento (01, 02…). */
	function computeBlockIndex(): number {
		const p = getPos();
		const targetPos = typeof p === 'number' ? p : 0;
		let index = 0;
		editor.state.doc.forEach((child, offset) => {
			if (offset < targetPos && child.type.name === 'flexiBlock') index += 1;
		});
		return index;
	}

	let blockIndex = $state(untrack(() => computeBlockIndex()));

	$effect(() => {
		const onTransaction = () => {
			blockIndex = computeBlockIndex();
		};
		editor.on('transaction', onTransaction);
		return () => editor.off('transaction', onTransaction);
	});

	let errors = $state<Record<string, string>>({});
	const errorCount = $derived(Object.values(errors).filter(Boolean).length);

	const menuItems = $derived<RowMenuItem[]>([
		{
			id: 'remove',
			icon: 'remove',
			label: t('fields.remove'),
			onSelect: () => deleteNode(),
		},
	]);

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
		<CollapsibleRow
			collapsed={collapsed}
			{disabled}
			sortable
			hasError={errorCount > 0}
			toggleLabel={collapsed ? t('fields.expand') : t('fields.collapse')}
			dragLabel={t('fields.dragBlock')}
			dragTitle={t('fields.dragToReorder')}
			dragHandleAttrs={{ 'data-drag-handle': '' }}
			onToggle={() => (collapsed = !collapsed)}
		>
			{#snippet header()}
				<BlockRowHeader
					index={blockIndex}
					label={blockLabel}
					name={String(attrs.blockName ?? '')}
					placeholder={t('fields.untitled')}
					disableName={!block || block.disableBlockName === true}
					{disabled}
					{errorCount}
					onNameInput={setBlockName}
				/>
			{/snippet}
			{#snippet actions()}
				<RowActionsMenu label={t('fields.blockActions')} items={menuItems} {disabled} />
			{/snippet}
			{#snippet children()}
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
			{/snippet}
		</CollapsibleRow>
	</div>
</NodeViewWrapper>

<style>
	.rtf-block {
		margin: calc(var(--base, 20px) * 0.5) 0;
	}

	.rtf-block[data-selected='true'] :global(.fx-row) {
		border-color: var(--admin-accent);
	}
</style>
