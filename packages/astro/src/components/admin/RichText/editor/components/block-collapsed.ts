/**
 * Estado de plegado de los bloques embebidos (`flexiBlock`), fuera del ciclo de
 * vida del NodeView.
 *
 * Al mover un bloque, ProseMirror puede recrear su NodeView; si el estado viviera
 * en un `$state` del componente, se perdería. Y tiene que ser compartido entre
 * instancias: en Svelte 5 el `<script>` de un componente se ejecuta por
 * instancia, así que un `WeakMap` declarado allí no se ve entre el NodeView que
 * se destruye y el que se crea. Este módulo se evalúa una sola vez.
 *
 * Las claves son los `Node` de ProseMirror: al arrastrar/mover un bloque, el
 * slice reutiliza la misma instancia de nodo, así que el plegado sigue al nodo;
 * si un `updateAttributes` crea un Node nuevo, el NodeView lo re-registra. No se
 * persiste nada: es estado de vista, como el plegado de `BlockEditor`.
 *
 * Se guarda el booleano explícito (también `false`) para que un bloque expandido
 * a mano no vuelva al default `initBlocksCollapsed`/`block.initCollapsed`; sin
 * entrada en el mapa, `isBlockCollapsed` usa ese default de init.
 */
const collapsedNodes = new WeakMap<object, boolean>();

/** Estado de inserción pendiente: lo consume el NodeView del bloque recién montado. */
let pendingInsertCollapsed: boolean | null = null;

export function isBlockCollapsed(node: object, defaultCollapsed = false): boolean {
	const explicit = collapsedNodes.get(node);
	return explicit === undefined ? defaultCollapsed : explicit;
}

export function setBlockCollapsed(node: object, collapsed: boolean): void {
	collapsedNodes.set(node, collapsed);
}

export function clearBlockCollapsed(node: object): void {
	collapsedNodes.delete(node);
}

/**
 * Marca el estado de plegado del siguiente NodeView de bloque que se monte
 * (la inserción desde el menú es síncrona). Así `insertBlocksCollapsed` manda
 * en las altas y no se confunde con el default de init.
 */
export function withInsertedBlockState<T>(collapsed: boolean, insert: () => T): T {
	pendingInsertCollapsed = collapsed;
	try {
		return insert();
	} finally {
		pendingInsertCollapsed = null;
	}
}

export function consumeInsertedBlockState(): boolean | null {
	const state = pendingInsertCollapsed;
	pendingInsertCollapsed = null;
	return state;
}
