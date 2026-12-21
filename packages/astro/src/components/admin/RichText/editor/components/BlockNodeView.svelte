<script lang="ts">
	import { onMount, untrack, type Component } from 'svelte';
	import { NodeViewWrapper } from '@flexicms/richtext';
	import type { NodeViewProps } from '@tiptap/core';
	import type { FormBlocksMeta, FormFieldMeta } from '@flexicms/core/admin/form-meta';
	import { isFieldDisabled, isFieldRenderable } from '@flexicms/core/admin/field-access';
	import { countErrorsUnderPrefix } from '@flexicms/core/admin/field-errors';
	import { resolveConfiguredLabel } from '@flexicms/core/flexi/labels';
	import CollapsibleRow from '../../../CollapsibleRow.svelte';
	import BlockRowHeader from '../../../BlockRowHeader.svelte';
	import RowActionsMenu from '../../../RowActionsMenu.svelte';
	import type { RowMenuItem } from '../../../row-menu';
	import { getTranslation } from '../../../../../svelte-i18n.svelte';
	import {
		clearBlockCollapsed,
		consumeInsertedBlockState,
		isBlockCollapsed,
		setBlockCollapsed,
	} from './block-collapsed';

	interface Props extends NodeViewProps {}

	let { node, extension, editor, selected, updateAttributes, deleteNode, getPos }: Props = $props();

	/**
	 * `FieldRenderer` se importa bajo demanda para romper la dependencia circular
	 * de chunks: FieldRenderer → RichTextEditor (dinámico) → Runtime → BlockNodeView
	 * → FieldRenderer. Un ciclo estático/dinámico entre chunks hace que el loader
	 * de Vite apunte a un CSS inexistente al precargar el runtime del rich text.
	 */
	let FieldRenderer = $state<Component<any> | null>(null);
	let disposed = false;
	onMount(() => {
		void import('../../../FieldRenderer.svelte')
			.then((module) => {
				if (!disposed) FieldRenderer = module.default;
			})
			.catch((error) => {
				console.error('[flexicms] No se pudo cargar FieldRenderer del bloque rich text', error);
			});
		return () => {
			disposed = true;
		};
	});

	const translation = getTranslation();
	const { t } = translation;

	// Los bloques y el mode viajan en `options` de la extensión: dentro de un
	// NodeView no hay context del DocForm (se monta con el suyo propio).
	const blocks = $derived<FormBlocksMeta[]>(
		(extension.options as { blocks?: FormBlocksMeta[] }).blocks ?? [],
	);
	const mode = $derived.by(() => ((extension.options as { mode?: 'create' | 'edit' }).mode === 'create' ? 'create' : 'edit'));
	const fieldPath = $derived((extension.options as { path?: string }).path ?? '');
	const initBlocksCollapsed = $derived(
		(extension.options as { initBlocksCollapsed?: boolean }).initBlocksCollapsed === true,
	);

	const attrs = $derived(node.attrs as Record<string, unknown>);
	const block = $derived(blocks.find((b) => b.slug === String(attrs.blockType ?? '')));
	const disabled = $derived(!editor.isEditable);
	/** Default de init: override del bloque > init del campo > abierto. */
	const defaultCollapsed = $derived(block?.initCollapsed ?? initBlocksCollapsed);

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

	/**
	 * Índices de nodo del bloque dentro del `content` del documento (0-based en
	 * cada nivel): cuentan todos los nodos (párrafos, listas, headings…), no solo
	 * `flexiBlock`. Es la base del path de campos y errores:
	 * `<campo>.block.<indicesNodo>.<campoBloque>`, igual que en `collectErrors`,
	 * en la validación de servidor y en el número de nodo del toast.
	 */
	function computeBlockNodePath(): number[] {
		const p = getPos();
		const targetPos = typeof p === 'number' ? p : 0;
		let result: number[] | null = null;
		const visit = (parent: any, contentStart: number, prefix: number[]) => {
			parent.forEach((child: any, offset: number, index: number) => {
				if (result) return;
				const childPos = contentStart + offset;
				const childPath = [...prefix, index];
				if (childPos === targetPos && child.type.name === 'flexiBlock') {
					result = childPath;
					return;
				}
				if (
					child.content.size > 0 &&
					childPos < targetPos &&
					targetPos < childPos + child.nodeSize
				) {
					visit(child, childPos + 1, childPath);
				}
			});
		};
		visit(editor.state.doc, 0, []);
		return result ?? [0];
	}

	let nodePath = $state<number[]>(untrack(() => computeBlockNodePath()));

	$effect(() => {
		const onTransaction = () => {
			const next = computeBlockNodePath();
			if (next.join('.') !== nodePath.join('.')) nodePath = next;
		};
		editor.on('transaction', onTransaction);
		return () => editor.off('transaction', onTransaction);
	});

	const nodePathKey = $derived(nodePath.join('.'));
	const blockPath = $derived(
		`${fieldPath ? `${fieldPath}.` : ''}block.${nodePathKey}`,
	);
	/** Número de nodo visible en el header (mismo formato que el campo `blocks`). */
	const nodeNumberLabel = $derived(
		nodePath
			.map((part, depth) => (depth === 0 ? String(part + 1).padStart(2, '0') : String(part + 1)))
			.join('.'),
	);

	// El mapa de errores es el compartido del DocForm (FieldRenderer →
	// RichTextField → RichTextEditor → options): al publicar se marcan los campos
	// del bloque igual que al validar en vivo, sin estado local duplicado.
	const getErrors = $derived(
		(extension.options as { getErrors?: () => Record<string, string> }).getErrors,
	);
	const allErrors = $derived(getErrors?.() ?? {});
	const errorCount = $derived(countErrorsUnderPrefix(allErrors, blockPath));
	const getSubmittedErrors = $derived(
		(extension.options as { getSubmittedErrors?: () => Record<string, string> }).getSubmittedErrors,
	);
	const submittedErrors = $derived(getSubmittedErrors?.() ?? {});
	/**
	 * El número de nodo solo se muestra si el bloque tiene errores originados
	 * por una validación de submit/servidor (hay toast al que asociarlo), nunca
	 * en errores en vivo sueltos.
	 */
	const errorIndexLabel = $derived(
		errorCount > 0 && countErrorsUnderPrefix(submittedErrors, blockPath) > 0
			? nodeNumberLabel
			: undefined,
	);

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
	let collapsed = $state(
		untrack(() => {
			const inserted = consumeInsertedBlockState();
			return inserted ?? isBlockCollapsed(node, defaultCollapsed);
		}),
	);
	let currentNode = untrack(() => node);

	$effect(() => {
		if (node !== currentNode) {
			const previous = currentNode;
			currentNode = node;
			clearBlockCollapsed(previous);
		}
		setBlockCollapsed(node, collapsed);
	});

	/**
	 * Un campo del bloque escribe en `attrs` del nodo (no en el draft del DocForm:
	 * el bloque vive dentro del documento richText). `updateAttributes` dispara
	 * `onUpdate` → `getJSON()`, que es el camino por el que todo el documento se
	 * persiste, igual que el resto del editor. La validación del campo la hace el
	 * `FieldRenderer` interno sobre el mapa compartido `errors`; el `onUpdate`
	 * del editor recalcula además los errores de todos los bloques.
	 */
	function handleFieldInput(nestedPath: string, nested: FormFieldMeta, value: unknown) {
		const fieldName = nestedPath.split('.').pop() ?? nested.name;
		updateAttributes({ [fieldName]: value });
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
			sortable={false}
			hasError={errorCount > 0}
			toggleLabel={collapsed ? t('fields.expand') : t('fields.collapse')}
			onToggle={() => (collapsed = !collapsed)}
		>
			{#snippet header()}
				<BlockRowHeader
					index={nodePath[0] ?? 0}
					showNumber={false}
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
				{#if errorIndexLabel}
					<span class="rtf-block-error-index">{errorIndexLabel}</span>
				{/if}
				<RowActionsMenu label={t('fields.blockActions')} items={menuItems} {disabled} />
			{/snippet}
			{#snippet children()}
				{#each block?.fields ?? [] as nested, bi (nested.name || `rtf-block-${bi}`)}
					{#if FieldRenderer && isFieldRenderable(nested, mode)}
						<FieldRenderer
							field={nested}
							path={`${blockPath}.${nested.name ?? ''}`}
							value={nested.name ? attrs[nested.name] : undefined}
							data={{}}
							sibling={attrs}
							errors={allErrors}
							{mode}
							disabled={isFieldDisabled(nested, mode, disabled)}
							oninput={(nestedPath: string, nestedValue: unknown) => handleFieldInput(nestedPath, nested, nestedValue)}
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

	.rtf-block-error-index {
		display: inline-flex;
		align-items: center;
		height: 24px;
		flex-shrink: 0;
		font-size: 12px;
		font-weight: 500;
		color: var(--theme-error-500);
	}
</style>
