/**
 * Señal `flexicms-changed` (agent-flows R4.3): parseo del payload y decisión
 * de refresco del host Admin sin machacar cambios sin guardar del formulario.
 */
export interface ChangedContentSignal {
	collections: string[];
	globals: string[];
}

export function parseChangedContentSignal(raw: unknown): ChangedContentSignal {
	if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
		return { collections: [], globals: [] };
	}
	const record = raw as Record<string, unknown>;
	const readList = (value: unknown): string[] => {
		if (!Array.isArray(value)) return [];
		const out: string[] = [];
		for (const item of value) {
			if (typeof item !== 'string') continue;
			const trimmed = item.trim();
			if (trimmed === '' || out.includes(trimmed)) continue;
			out.push(trimmed);
		}
		return out;
	};
	return { collections: readList(record.collections), globals: readList(record.globals) };
}

export interface ChangedRefreshView {
	collection?: string;
	global?: string;
	mode?: string;
}

export type ChangedRefreshAction =
	| 'ignore'
	| 'reload'
	| 'refresh-list'
	| 'refresh-document'
	| 'refresh-form'
	| 'toast-reload';

export function planChangedRefresh(args: {
	payload: unknown;
	view: ChangedRefreshView;
	referencedCollections?: readonly string[];
	dirty?: boolean;
}): ChangedRefreshAction {
	const signal = parseChangedContentSignal(args.payload);
	if (signal.collections.length === 0 && signal.globals.length === 0) return 'ignore';
	const collection = typeof args.view.collection === 'string' && args.view.collection !== ''
		? args.view.collection
		: undefined;
	const global = typeof args.view.global === 'string' && args.view.global !== ''
		? args.view.global
		: undefined;
	const ownAffected = Boolean(
		(collection && signal.collections.includes(collection)) ||
			(global && signal.globals.includes(global)),
	);
	const relatedAffected =
		!ownAffected &&
		(args.referencedCollections ?? []).some((slug) => signal.collections.includes(slug));
	if (!ownAffected && !relatedAffected) return 'ignore';
	if (args.dirty === true) return 'toast-reload';
	if (!ownAffected) return 'refresh-form';
	// agent-flows R4.3 (aclarado 2026-12-26): la vista propia se refresca en
	// sitio (lista o documento) para no recargar la página ni cortar el stream
	// del chat; `reload` queda solo como fallback para modos sin refresco en
	// sitio (p. ej. create) o si no hay puente montado.
	if (args.view.mode === 'list' && collection) return 'refresh-list';
	if (args.view.mode === 'edit') return 'refresh-document';
	if (args.view.mode === 'create') return 'refresh-form';
	return 'reload';
}
