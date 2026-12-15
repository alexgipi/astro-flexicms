import { LIVE_PREVIEW_MESSAGE_TYPE } from './constants.ts';
import type { LivePreviewMessageEvent } from './types.ts';

/** Valida origin y discriminador antes de consumir cualquier mensaje (R6.4/R7.2). */
export function isLivePreviewEvent<T>(
	event: MessageEvent,
	serverURL: string,
): event is LivePreviewMessageEvent<T> {
	const data = event.data as { type?: unknown } | null;
	return (
		event.origin === serverURL &&
		data !== null &&
		typeof data === 'object' &&
		data.type === LIVE_PREVIEW_MESSAGE_TYPE
	);
}
