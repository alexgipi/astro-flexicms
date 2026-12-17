import { LIVE_PREVIEW_MESSAGE_TYPE, LIVE_PREVIEW_MESSAGE_VERSION } from './constants.ts';
import type { LivePreviewMode } from './types.ts';

/**
 * Avisa al Admin (padre del iframe o `opener` del popup) de que el frontend
 * está listo.
 *
 * El iframe puede cargar antes de que la isla del Admin hidre e instale su
 * listener: un único `ready` se pierde y el emisor se queda sin handshake
 * (sin mensajes de form state y con `isLoading` colgado). Se reenvía hasta
 * recibir un mensaje del Admin (ACK) o hasta un número acotado de intentos.
 */
export function ready({
  serverURL,
  mode = 'server',
}: {
  serverURL: string;
  /** `client` cuando el frontend consume form state (hook `useLivePreview`); `server` (default) solo escucha eventos de documento. */
  mode?: LivePreviewMode;
}): void {
  if (typeof window === 'undefined') return;
  const target = window.opener ?? window.parent;
  if (!target) return;

  const message = {
    type: LIVE_PREVIEW_MESSAGE_TYPE,
    version: LIVE_PREVIEW_MESSAGE_VERSION,
    ready: true,
    mode,
  };
  target.postMessage(message, serverURL);
  if (typeof setInterval !== 'function') return;

  let acknowledged = false;
  let attempts = 0;
  const onAck = (event: MessageEvent): void => {
    const data = event.data as { type?: unknown; ready?: unknown } | null;
    if (
      event.origin === serverURL &&
      data?.type === LIVE_PREVIEW_MESSAGE_TYPE &&
      data.ready !== true
    ) {
      acknowledged = true;
    }
  };
  window.addEventListener('message', onAck);
  const timer = setInterval(() => {
    if (acknowledged || ++attempts > 20) {
      clearInterval(timer);
      window.removeEventListener('message', onAck);
      return;
    }
    target.postMessage(message, serverURL);
  }, 250);
}
