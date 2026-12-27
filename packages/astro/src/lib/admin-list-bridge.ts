/**
 * Puente de refresco en sitio de los listados de colección (agent-flows R4.3):
 * `CollectionView` registra su recarga de datos al montar y `AdminChat` la
 * invoca cuando la señal `flexicms-changed` afecta a la colección de la vista,
 * de modo que la lista se actualiza sin recargar la página ni cortar el chat.
 */
export interface CollectionListBridge {
	slug: string;
	refresh: () => void | Promise<void>;
}

const bridges: CollectionListBridge[] = [];

export function registerCollectionListBridge(bridge: CollectionListBridge): () => void {
	bridges.push(bridge);
	return () => {
		const index = bridges.indexOf(bridge);
		if (index >= 0) bridges.splice(index, 1);
	};
}

/** Devuelve el puente más reciente para `slug` (o el último registrado sin slug). */
export function getCollectionListBridge(slug?: string): CollectionListBridge | null {
	for (let index = bridges.length - 1; index >= 0; index -= 1) {
		const bridge = bridges[index];
		if (!slug || bridge.slug === slug) return bridge ?? null;
	}
	return null;
}

export function hasCollectionListBridge(slug?: string): boolean {
	return getCollectionListBridge(slug) !== null;
}
