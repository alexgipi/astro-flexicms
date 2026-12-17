import {
  DOCUMENT_EVENT_TYPE,
  LIVE_PREVIEW_MESSAGE_TYPE,
  LIVE_PREVIEW_MESSAGE_VERSION,
} from '@flexicms/live-preview';
import { toCloneableData } from './live-preview-clone';
import { fetchLivePreviewUrl } from './live-preview-client';
import type { PreviewPayload } from './preview-client';

export interface LivePreviewEmitterArgs {
  /** Documento persistido (tras save): se usa en los eventos document-level. */
  getDocument: () => Record<string, unknown>;
  /**
   * Estado vivo del formulario (sin guardar): se usa en el modo client-side.
   * En DocForm es `toBody()`; `current` es el doc guardado y estaría obsoleto
   * mientras el usuario edita. Si no se provee, cae a `getDocument()`.
   */
  getFormState?: () => Record<string, unknown>;
  /** `iframe.contentWindow` o el handle del popup, según el modo activo. */
  getTarget: () => Window | null;
  /** URL actual del panel; determina el origin permitido del postMessage. */
  getURL: () => string | null;
  /** Solo se emite cuando el preview está abierto y tiene URL. */
  isActive: () => boolean;
  /** Identidad de la entidad para el endpoint de resolución y los mensajes. */
  payload: () => PreviewPayload;
  /**
   * Nueva URL resuelta: si cambió, el iframe navega (binding del `src`); si no
   * cambió, el Admin no actúa — el refresh del contenido es responsabilidad
   * del frontend (parity con Payload: `RefreshRouteOnSave` vive en el
   * consumidor, no se fuerza ningún reload del iframe).
   */
  setURL: (url: string | null) => void;
}

/**
 * live-preview/spec R3.4/R4/R5/R7: emisor compartido por DocForm y GlobalView.
 * El handshake `ready` del frontend habilita el postMessage; el origin del
 * destino se deriva siempre de la URL resuelta (config de confianza).
 */
export function createLivePreviewEmitter(args: LivePreviewEmitterArgs) {
  let handshakeDone = false;
  // `client` solo si el frontend lo declara en `ready` (hook useLivePreview).
  // En server-side el refresco lo dispara el save/autosave, no el form state.
  let clientMode = false;
  let lastDocument: Record<string, unknown> = {};

  function targetOrigin(): string {
    try {
      return new URL(args.getURL() ?? window.location.origin).origin;
    } catch {
      return window.location.origin;
    }
  }

  function identity() {
    const payload = args.payload();
    return {
      ...(payload.collection !== undefined ? { collection: payload.collection } : {}),
      ...(payload.global !== undefined ? { global: payload.global } : {}),
      ...(payload.id !== undefined ? { id: payload.id } : {}),
      ...(payload.locale !== undefined ? { locale: payload.locale } : {}),
    };
  }

  function post(type: string, data: Record<string, unknown>, action?: string): void {
    if (!handshakeDone || !args.isActive()) return;
    const target = args.getTarget();
    if (!target) return;
    target.postMessage(
      {
        type,
        version: LIVE_PREVIEW_MESSAGE_VERSION,
        // El form state de las islas Svelte son proxies de `$state` que el
        // structured clone de postMessage no puede serializar: se copia a un
        // objeto plain antes de enviar (DataCloneError si no).
        data: toCloneableData(data),
        ...identity(),
        ...(action !== undefined ? { action } : {}),
      },
      targetOrigin(),
    );
  }

  /** ACK mínimo al `ready` en modo server: no transporta form state. */
  function postAck(): void {
    if (!handshakeDone || !args.isActive()) return;
    const target = args.getTarget();
    if (!target) return;
    target.postMessage(
      {
        type: LIVE_PREVIEW_MESSAGE_TYPE,
        version: LIVE_PREVIEW_MESSAGE_VERSION,
        ack: true,
      },
      targetOrigin(),
    );
  }

  /** El frontend avisa de que está listo: se le reenvía el estado actual. */
  function handleMessage(event: MessageEvent): void {
    if (event.origin !== targetOrigin()) return;
    const data = event.data as { type?: unknown; ready?: unknown; mode?: unknown } | null;
    if (!data || typeof data !== 'object') return;
    if (data.type !== LIVE_PREVIEW_MESSAGE_TYPE || data.ready !== true) return;
    handshakeDone = true;
    clientMode = data.mode === 'client';
    if (clientMode) post(LIVE_PREVIEW_MESSAGE_TYPE, lastDocument);
    else postAck();
  }

  /** Re-resuelve la URL: si cambió, el iframe navega (via `setURL`). */
  async function reResolve(): Promise<void> {
    args.setURL(await fetchLivePreviewUrl(args.payload()));
  }

  /** Tras draft save/autosave/publish (server-side). */
  async function sendDocumentEvent(action: 'draft' | 'autosave' | 'publish' | 'unpublish'): Promise<void> {
    lastDocument = args.getDocument();
    post(DOCUMENT_EVENT_TYPE, lastDocument, action);
    await reResolve();
  }

  /**
   * Form state sin debounce (client-side): sin recargar el iframe y sin
   * re-resolver la URL (en client-side la ruta no depende de campos sin
   * guardar; si cambia el slug se resolverá en el siguiente save).
   * En modo server no hace nada: el refresco cuelga del autosave/save.
   */
  async function sendFormState(): Promise<void> {
    if (handshakeDone && !clientMode) return;
    // El modo client-side necesita los valores que el usuario está editando
    // ahora mismo. `current` solo se actualiza al guardar y enviarlo aquí
    // dejaría el preview congelado en el último doc persistido (R5/R6).
    lastDocument = (args.getFormState ?? args.getDocument)();
    if (!handshakeDone) return; // handleMessage lo reenvía al recibir `ready`
    post(LIVE_PREVIEW_MESSAGE_TYPE, lastDocument);
  }

  return {
    get ready() {
      return handshakeDone;
    },
    handleMessage,
    sendDocumentEvent,
    sendFormState,
  };
}

export type LivePreviewEmitter = ReturnType<typeof createLivePreviewEmitter>;
