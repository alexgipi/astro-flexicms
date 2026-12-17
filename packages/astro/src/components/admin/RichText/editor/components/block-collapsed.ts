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
 */
const collapsedNodes = new WeakMap<object, boolean>();

export function isBlockCollapsed(node: object): boolean {
	return collapsedNodes.get(node) === true;
}

export function setBlockCollapsed(node: object, collapsed: boolean): void {
	if (collapsed) collapsedNodes.set(node, true);
	else collapsedNodes.delete(node);
}
