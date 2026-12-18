// Portapapeles compartido para filas de campos `array` y `blocks` (paridad con Payload:
// Copy Row / Paste Row). El estado es reactivo entre instancias y se persiste en
// localStorage, igual que `_payloadClipboard`.
const STORAGE_KEY = '_flexicmsRowClipboard';

export type RowClipboardType = 'array' | 'blocks';

interface StoredRowClipboard {
	kind: 'row';
	type: RowClipboardType;
	row: Record<string, unknown>;
}

interface RowClipboardState {
	type: RowClipboardType;
	row: Record<string, unknown>;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
	return !!value && typeof value === 'object' && !Array.isArray(value);
}

function isValidRow(type: RowClipboardType, value: unknown): value is Record<string, unknown> {
	if (!isPlainObject(value)) return false;
	if (type === 'blocks') return typeof value.blockType === 'string';
	return true;
}

function cloneValue<T>(value: T): T {
	if (Array.isArray(value)) {
		return value.map((item) => cloneValue(item)) as T;
	}
	if (value && typeof value === 'object') {
		const clone: Record<string, unknown> = {};
		for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
			clone[key] = cloneValue(entry);
		}
		return clone as T;
	}
	return value;
}

function readStored(): RowClipboardState | null {
	if (typeof localStorage === 'undefined') return null;
	try {
		const raw = localStorage.getItem(STORAGE_KEY);
		if (!raw) return null;
		const parsed = JSON.parse(raw) as Partial<StoredRowClipboard> | null;
		if (!parsed || parsed.kind !== 'row') return null;
		if (parsed.type !== 'array' && parsed.type !== 'blocks') return null;
		if (!isValidRow(parsed.type, parsed.row)) return null;
		return { type: parsed.type, row: cloneRow(parsed.row) };
	} catch {
		return null;
	}
}

let clipboard = $state<RowClipboardState | null>(readStored());

/** Clona en profundidad una fila sin conservar su `_key` local. */
export function cloneRow(row: Record<string, unknown>): Record<string, unknown> {
	const clone = cloneValue(row);
	delete clone._key;
	return clone;
}

/** Fila copiada actualmente (o `null` si no hay ninguna). Reactivo. */
export function getRowClipboard(): { type: RowClipboardType; row: Record<string, unknown> } | null {
	return clipboard ? { type: clipboard.type, row: clipboard.row } : null;
}

/** Guarda una copia profunda de la fila para pegarla después en un campo del mismo tipo. */
export function copyRow(type: RowClipboardType, row: Record<string, unknown>): void {
	const copy = cloneRow(row);
	if (!isValidRow(type, copy)) return;
	clipboard = { type, row: copy };
	if (typeof localStorage === 'undefined') return;
	try {
		const stored: StoredRowClipboard = { kind: 'row', type, row: copy };
		localStorage.setItem(STORAGE_KEY, JSON.stringify(stored));
	} catch {
		// Sin almacenamiento disponible: el portapapeles sigue funcionando en memoria.
	}
}
