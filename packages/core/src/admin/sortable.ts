import Sortable from 'sortablejs';

export type SortableEvent = Sortable.SortableEvent;

/** Structural equivalent of Svelte's `Action<HTMLElement, SortableListOptions>`. */
export type SortableListAction = (
	node: HTMLElement,
	initialOptions: SortableListOptions,
) => {
	update(next: SortableListOptions): void;
	destroy(): void;
};

export type SortableListOptions = Pick<
	Sortable.Options,
	'animation' | 'disabled' | 'draggable' | 'filter' | 'handle' | 'preventOnFilter'
> & {
	onEnd?: (event: Sortable.SortableEvent) => void;
};

export function buildSortableOptions(
	options: SortableListOptions,
	onEnd: (event: SortableEvent) => void,
): Sortable.Options {
	return {
		animation: options.animation ?? 180,
		disabled: options.disabled ?? false,
		...(options.draggable !== undefined ? { draggable: options.draggable } : {}),
		...(options.filter !== undefined ? { filter: options.filter } : {}),
		...(options.handle !== undefined ? { handle: options.handle } : {}),
		...(options.preventOnFilter !== undefined ? { preventOnFilter: options.preventOnFilter } : {}),
		ghostClass: 'admin-sortable-ghost',
		chosenClass: 'admin-sortable-chosen',
		onEnd,
	};
}

/** Svelte action wrapper that keeps SortableJS in sync with reactive options. */
export const sortableList: SortableListAction = (node, initialOptions) => {
	let currentOptions = initialOptions;
	const instance = Sortable.create(node, buildSortableOptions(
		initialOptions,
		(event) => currentOptions.onEnd?.(event),
	));

	return {
		update(nextOptions) {
			const previousOptions = currentOptions;
			currentOptions = nextOptions;
			if ((nextOptions.animation ?? 180) !== (previousOptions.animation ?? 180)) {
				instance.option('animation', nextOptions.animation ?? 180);
			}
			if ((nextOptions.disabled ?? false) !== (previousOptions.disabled ?? false)) {
				instance.option('disabled', nextOptions.disabled ?? false);
			}
			if (nextOptions.draggable !== previousOptions.draggable && nextOptions.draggable !== undefined) {
				instance.option('draggable', nextOptions.draggable);
			}
			if (nextOptions.handle !== previousOptions.handle && nextOptions.handle !== undefined) {
				instance.option('handle', nextOptions.handle);
			}
			if (nextOptions.filter !== previousOptions.filter && nextOptions.filter !== undefined) {
				instance.option('filter', nextOptions.filter);
			}
			if (nextOptions.preventOnFilter !== previousOptions.preventOnFilter && nextOptions.preventOnFilter !== undefined) {
				instance.option('preventOnFilter', nextOptions.preventOnFilter);
			}
		},
		destroy() {
			instance.destroy();
		},
	};
};

/** Copy an array with the item moved from one valid index to another. */
export function moveSortableItem<T>(
	items: readonly T[],
	oldIndex: number | undefined,
	newIndex: number | undefined,
): T[] {
	if (
		oldIndex === undefined ||
		newIndex === undefined ||
		oldIndex < 0 ||
		newIndex < 0 ||
		oldIndex >= items.length ||
		newIndex >= items.length ||
		oldIndex === newIndex
	) {
		return [...items];
	}

	const next = [...items];
	const [moved] = next.splice(oldIndex, 1);
	next.splice(newIndex, 0, moved);
	return next;
}

/** Use draggable-only indexes for lists with non-sortable siblings. */
export function sortableIndexes(
	event: SortableEvent,
	draggableOnly = true,
): { oldIndex: number | undefined; newIndex: number | undefined } {
	return {
		oldIndex: draggableOnly ? (event.oldDraggableIndex ?? event.oldIndex) : event.oldIndex,
		newIndex: draggableOnly ? (event.newDraggableIndex ?? event.newIndex) : event.newIndex,
	};
}
