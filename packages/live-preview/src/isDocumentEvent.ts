import { DOCUMENT_EVENT_TYPE } from './constants.ts';
import type { LivePreviewMessageEvent } from './types.ts';

/** Eventos document-level tras save/autosave/publish (R4.1). */
export function isDocumentEvent<T>(
	event: MessageEvent,
	serverURL: string,
): event is LivePreviewMessageEvent<T> {
	const data = event.data as { type?: unknown } | null;
	return (
		event.origin === serverURL &&
		data !== null &&
		typeof data === 'object' &&
		data.type === DOCUMENT_EVENT_TYPE
	);
}
