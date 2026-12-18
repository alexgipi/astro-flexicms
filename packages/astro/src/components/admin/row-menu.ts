export type RowMenuIcon = 'plus' | 'copy' | 'paste' | 'remove' | 'move-up' | 'move-down';

export type RowMenuActionId =
	| 'moveUp'
	| 'moveDown'
	| 'addBelow'
	| 'duplicate'
	| 'copyRow'
	| 'pasteRow'
	| 'remove';

export interface RowMenuEntry {
	id: RowMenuActionId;
	icon: RowMenuIcon;
	disabled?: boolean;
}

export interface RowMenuItem {
	id: string;
	label: string;
	icon: RowMenuIcon;
	onSelect: () => void;
	disabled?: boolean;
}

export interface RowMenuState {
	type: 'array' | 'blocks';
	isSortable: boolean;
	isFirst: boolean;
	isLast: boolean;
	atMaxRows: boolean;
	atMinRows: boolean;
	hasClipboard: boolean;
	clipboardAllowed: boolean;
	/** Solo `blocks`: si queda algún tipo de bloque añadible (`filterOptions`). */
	hasAddableBlocks?: boolean;
}

/**
 * Entradas visibles del menú de acciones de una fila (paridad con Payload):
 * - `array`: Move Up / Move Down condicionados a la posición (`isSortable`).
 * - `blocks`: sin mover (se reordena con el handle).
 * - Con `maxRows` alcanzado no se muestran ni «Add Below» ni «Duplicate».
 */
export function rowMenuEntries(state: RowMenuState): RowMenuEntry[] {
	const entries: RowMenuEntry[] = [];
	if (state.type === 'array' && state.isSortable) {
		if (!state.isFirst) entries.push({ id: 'moveUp', icon: 'move-up' });
		if (!state.isLast) entries.push({ id: 'moveDown', icon: 'move-down' });
	}
	const canAddBelow =
		!state.atMaxRows && (state.type === 'array' || state.hasAddableBlocks !== false);
	if (canAddBelow) {
		entries.push({ id: 'addBelow', icon: 'plus' });
		entries.push({ id: 'duplicate', icon: 'copy' });
	}
	entries.push({ id: 'copyRow', icon: 'copy' });
	entries.push({
		id: 'pasteRow',
		icon: 'paste',
		disabled: !state.hasClipboard || !state.clipboardAllowed,
	});
	entries.push({ id: 'remove', icon: 'remove', disabled: state.atMinRows });
	return entries;
}
