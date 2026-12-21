/** Lee un valor desde un path punteado (`gallery`, `gallery.0.url`). */
export function getPathValue(root: Record<string, unknown> | undefined, path: string): unknown {
	if (!root) return undefined;
	if (path === '') return root;
	const segments = path.split('.');
	let current: unknown = root;
	for (const segment of segments) {
		if (current === null || current === undefined) return undefined;
		if (!Array.isArray(current) && typeof current !== 'object') return undefined;
		current = (current as Record<string, unknown>)[segment];
	}
	return current;
}

/** Escribe un valor en un path punteado, creando objetos/arrays intermedios. */
export function setPathValue(root: Record<string, unknown>, path: string, value: unknown): void {
	if (path === '') return;
	const segments = path.split('.');
	let current: Record<string, unknown> = root;
	for (let i = 0; i < segments.length - 1; i += 1) {
		const segment = segments[i];
		const next = current[segment];
		if (next === null || next === undefined || typeof next !== 'object') {
			const created = /^\d+$/.test(segments[i + 1]) ? [] : {};
			current[segment] = created;
			current = created;
		} else {
			current = next as Record<string, unknown>;
		}
	}
	current[segments[segments.length - 1]] = value;
}

/** Genera un id de fila persistido (UUID; mismo criterio que el `id` de documentos). */
export function rowId(): string {
	return typeof crypto !== 'undefined' && 'randomUUID' in crypto
		? crypto.randomUUID()
		: `row_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

/** Genera una clave efímera estable por fila (no se persiste; array/spec R4). */
export function rowKey(): string {
	return typeof crypto !== 'undefined' && 'randomUUID' in crypto
		? crypto.randomUUID()
		: `row_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

/** Quita la clave efímera `_key` de una fila (copiando). */
export function stripRowKeys<T>(value: T): T {
	if (Array.isArray(value)) {
		return value.map((item) => stripRowKeys(item)) as T;
	}
	if (value && typeof value === 'object') {
		const record = value as Record<string, unknown>;
		const out: Record<string, unknown> = {};
		for (const [key, item] of Object.entries(record)) {
			if (key === '_key') continue;
			out[key] = stripRowKeys(item);
		}
		return out as T;
	}
	return value;
}