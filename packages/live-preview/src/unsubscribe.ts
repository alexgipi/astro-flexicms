/** Da de baja el handler devuelto por `subscribe`. */
export function unsubscribe(handler: (event: MessageEvent) => void): void {
	if (typeof window === 'undefined') return;
	window.removeEventListener('message', handler);
}
