<script lang="ts">
	import { untrack } from 'svelte';
	import { computePosition } from '@floating-ui/dom';
	import {
		DragHandlePlugin,
		dragHandlePluginDefaultKey,
		normalizeNestedOptions,
	} from '@tiptap/extension-drag-handle';

	import { GripVerticalIcon, PlusIcon } from './components/icons';

	let {
		editor,
		class: className = 'drag-handle',
		pluginKey = dragHandlePluginDefaultKey,
		computePositionConfig = {},
		onNodeChange,
		onElementDragStart,
		onElementDragEnd,
		showAdd = false,
		onAdd,
		addLabel = 'Insertar bloque',
		addIcon = undefined,
		dragLabel = 'Arrastrar bloque',
		pinnedNode = undefined,
		children,
	} = $props();

	type PinnedNode = { pos: number; id: number } | null;

	let element: HTMLElement | undefined = $state();

	let lastHovered: { pos: number; node: any } | null = null;

	function handleNodeChangeFromPlugin(data: { editor: any; node: any; pos: number }) {
		if (data.node && data.pos >= 0) {
			lastHovered = { pos: data.pos, node: data.node };
		}
		onNodeChange?.(data);
	}

	async function showHandleAt(pos: number): Promise<boolean> {
		if (!element || !editor || editor.isDestroyed) return false;
		const dom = editor.view.nodeDOM(pos);
		if (!(dom instanceof Element)) return false;
		if (!editor.state.doc.nodeAt(pos)) return false;
		element.style.pointerEvents = 'auto';
		element.style.visibility = '';
		const { x, y, strategy } = await computePosition(dom, element, {
			placement: 'left-start',
			strategy: 'absolute',
			...computePositionConfig,
		});
		if (!element) return false;
		Object.assign(element.style, {
			position: strategy,
			left: `${x}px`,
			top: `${y}px`,
		});
		return true;
	}

	$effect(() => {
		if (!element || !editor || editor.isDestroyed) return;

		const handle = DragHandlePlugin({
			editor,
			element,
			pluginKey,
			computePositionConfig: {
				placement: 'left-start',
				strategy: 'absolute',
				...computePositionConfig,
			},
			onNodeChange: handleNodeChangeFromPlugin,
			onElementDragStart,
			onElementDragEnd,
			nestedOptions: normalizeNestedOptions(false),
		});

		// Según la versión, devuelve { plugin, unbind } o directamente el plugin
		if (editor.view) {
			editor.registerPlugin(handle.plugin ?? handle);
		}

		return () => {
			handle.unbind?.();
			if (!editor.isDestroyed) editor.unregisterPlugin(pluginKey);
		};
	});

	/**
	 * Al salir del editor con el ratón, el plugin oculta el handle y limpia su
	 * nodo activo. Mantenerlo pineado en el último nodo con hover: esperamos a
	 * que el plugin procese su mouseleave (microtask) y lo volvemos a mostrar.
	 */
	$effect(() => {
		if (!element || !editor || editor.isDestroyed) return;
		const dom = editor.view.dom;
		const onMouseLeave = () => {
			queueMicrotask(() => {
				if (!editor || editor.isDestroyed || !editor.isEditable || editor.view.dragging) return;
				const last = lastHovered;
				if (!last) return;
				const node = editor.state.doc.nodeAt(last.pos);
				if (!node) return;
				void showHandleAt(last.pos).then((shown) => {
					if (shown) onNodeChange?.({ editor, node, pos: last.pos });
				});
			});
		};
		dom.addEventListener('mouseleave', onMouseLeave);
		return () => dom.removeEventListener('mouseleave', onMouseLeave);
	});

	/**
	 * Pin explícito (R5.10): tras pulsar **+** en un nodo con contenido, el editor
	 * inserta y enfoca un párrafo nuevo y pide mostrar el handle ahí aunque el
	 * ratón siga sobre el nodo anterior. El plugin de Tiptap no expone setter de
	 * su `currentNode`, así que posicionamos el elemento igual que él (floating-ui
	 * con placement left-start) y avisamos del nodo activo hasta el próximo
	 * mousemove real, que vuelve a tomar el control.
	 */
	$effect(() => {
		const pin: PinnedNode = pinnedNode ?? null;
		if (!pin) return;
		// Solo reacciona a un pin nuevo (identidad de `pin`): los cambios de
		// selección/foco del editor no deben volver a mover el handle al nodo
		// pinned después de que el ratón haya pasado por otro nodo.
		untrack(() => {
			if (!element || !editor || editor.isDestroyed) return;
			const node = editor.state.doc.nodeAt(pin.pos);
			if (!node) return;
			lastHovered = { pos: pin.pos, node };
			onNodeChange?.({ editor, node, pos: pin.pos });
			void showHandleAt(pin.pos);
		});
	});

	function onAddPointerDown(event: PointerEvent | MouseEvent) {
		// El + vive dentro del contenedor flotante que el plugin hace `draggable`:
		// detener pointerdown evita que pulsar + inicie un arrastre del bloque.
		event.preventDefault();
		event.stopPropagation();
	}

	function onAddClick(event: MouseEvent) {
		event.preventDefault();
		event.stopPropagation();
		onAdd?.();
	}
</script>

<div bind:this={element} class={className} style="visibility: hidden; position: absolute;">
	<div class="drag-handle-inner" role="presentation" title={dragLabel}>
		{#if children}
			{@render children()}
		{:else}
			<span class="drag-handle-icon" aria-hidden="true"><GripVerticalIcon /></span>
		{/if}
	</div>
	{#if showAdd}
		<button
			type="button"
			class="drag-handle-add"
			aria-label={addLabel}
			title={addLabel}
			draggable="false"
			onpointerdown={onAddPointerDown}
			onmousedown={onAddPointerDown}
			onclick={onAddClick}
		>
			{#if addIcon}
				<span class="drag-handle-add-icon" aria-hidden="true">{@html addIcon}</span>
			{:else}
				<span class="drag-handle-add-icon" aria-hidden="true"><PlusIcon /></span>
			{/if}
		</button>
	{/if}
</div>

<style>
	.drag-handle-inner,
	.drag-handle-add {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 22px;
		height: 22px;
		padding: 0;
		border: 0;
		border-radius: var(--admin-radius-sm, 4px);
		background: var(--admin-bg, var(--theme-elevation-0, #fff));
		color: inherit;
		user-select: none;
	}

	.drag-handle-inner {
		cursor: grab;
	}

	.drag-handle-add {
		cursor: pointer;
	}

	.drag-handle-inner:hover,
	.drag-handle-add:hover {
		background: var(--theme-elevation-100, #ebebeb);
	}

	.drag-handle-add-icon,
	.drag-handle-icon {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 16px;
		height: 16px;
		font-size: 12px;
	}

	.drag-handle-icon :global(svg),
	.drag-handle-add-icon :global(svg) {
		width: 16px;
		height: 16px;
	}

	:global(.drag-handle) {
		display: inline-flex;
		align-items: center;
		gap: 0;
	}
</style>
