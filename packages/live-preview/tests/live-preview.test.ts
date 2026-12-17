import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DOCUMENT_EVENT_TYPE,
  LIVE_PREVIEW_MESSAGE_TYPE,
  createMergeCache,
  handleMessage,
  isDocumentEvent,
  isLivePreviewEvent,
  mergeData,
  ready,
  resetCache,
  subscribe,
  unsubscribe,
} from '../src/index';

const SERVER = 'http://localhost:4321';

function fakeWindow() {
  const listeners = new Set<(event: MessageEvent) => void>();
  return {
    listeners,
    opener: null as { postMessage: ReturnType<typeof vi.fn> } | null,
    parent: { postMessage: vi.fn() },
    addEventListener: (type: string, handler: (event: MessageEvent) => void) => {
      if (type === 'message') listeners.add(handler);
    },
    removeEventListener: (type: string, handler: (event: MessageEvent) => void) => {
      if (type === 'message') listeners.delete(handler);
    },
  };
}

function messageEvent(data: unknown, origin = SERVER): MessageEvent {
  return { data, origin } as MessageEvent;
}

afterEach(() => {
  vi.unstubAllGlobals();
  resetCache();
});

describe('validación de mensajes (R6.4/R7)', () => {
  it('isLivePreviewEvent exige origin y discriminador', () => {
    const event = messageEvent({ type: LIVE_PREVIEW_MESSAGE_TYPE, ready: true });
    expect(isLivePreviewEvent(event, SERVER)).toBe(true);
    expect(isLivePreviewEvent(event, 'https://otro')).toBe(false);
    expect(isLivePreviewEvent(messageEvent({ type: 'otro' }), SERVER)).toBe(false);
    expect(isLivePreviewEvent(messageEvent(null), SERVER)).toBe(false);
  });

  it('isDocumentEvent distingue los eventos document-level', () => {
    const event = messageEvent({ type: DOCUMENT_EVENT_TYPE, data: {} });
    expect(isDocumentEvent(event, SERVER)).toBe(true);
    expect(isDocumentEvent(messageEvent({ type: LIVE_PREVIEW_MESSAGE_TYPE }), SERVER)).toBe(false);
    expect(isDocumentEvent(event, 'https://otro')).toBe(false);
  });
});

describe('handshake (R4.2/R6.1)', () => {
  it('ready reenvía el handshake hasta que el Admin contesta (isla que hidra tarde)', () => {
    const win = fakeWindow();
    vi.stubGlobal('window', win);
    const ticks: Array<() => void> = [];
    const clear = vi.fn();
    vi.stubGlobal('setInterval', vi.fn((fn: () => void) => { ticks.push(fn); return 1; }));
    vi.stubGlobal('clearInterval', clear);

    ready({ serverURL: SERVER });
    expect(win.parent.postMessage).toHaveBeenCalledTimes(1);
    ticks[0]?.();
    expect(win.parent.postMessage).toHaveBeenCalledTimes(2);

    // ACK del Admin: deja de reenviar y limpia el listener/temporizador.
    for (const listener of win.listeners) {
      listener(messageEvent({ type: LIVE_PREVIEW_MESSAGE_TYPE, data: { title: 'ok' } }));
    }
    ticks[0]?.();
    expect(clear).toHaveBeenCalled();
    const callsAfterAck = (win.parent.postMessage as ReturnType<typeof vi.fn>).mock.calls.length;
    ticks[0]?.();
    expect((win.parent.postMessage as ReturnType<typeof vi.fn>).mock.calls.length).toBe(callsAfterAck);
  });

  it('ready avisa al opener del popup y, si no hay opener, al parent del iframe', () => {
    const win = fakeWindow();
    vi.stubGlobal('window', win);
    ready({ serverURL: SERVER });
    expect(win.parent.postMessage).toHaveBeenCalledWith(
      { type: LIVE_PREVIEW_MESSAGE_TYPE, version: 1, ready: true, mode: 'server' },
      SERVER,
    );

    ready({ serverURL: SERVER, mode: 'client' });
    expect(win.parent.postMessage).toHaveBeenLastCalledWith(
      { type: LIVE_PREVIEW_MESSAGE_TYPE, version: 1, ready: true, mode: 'client' },
      SERVER,
    );

    const opener = { postMessage: vi.fn() };
    win.opener = opener;
    ready({ serverURL: SERVER });
    expect(opener.postMessage).toHaveBeenCalledOnce();
  });
});

describe('merge y repopulate (R5.2/R5.3)', () => {
  it('mergea sobre initialData y respeta depth/locale en la repoblación', async () => {
    const requestHandler = vi.fn(async ({ endpoint, data }: { endpoint: string; data: Record<string, unknown> }) => {
      expect(endpoint).toBe('pages/42');
      expect(data).toEqual({ depth: 2, locale: 'es' });
      return new Response(JSON.stringify({ doc: { id: 42, title: 'About' } }), { status: 200 });
    });
    const merged = await mergeData({
      collectionSlug: 'pages',
      data: { title: 'Borrador', author: { id: 42 } },
      depth: 2,
      initialData: { title: 'Guardado', extra: true },
      locale: 'es',
      requestHandler,
      serverURL: SERVER,
    });
    expect(merged).toEqual({ title: 'Borrador', extra: true, author: { id: 42, title: 'About' } });
    expect(requestHandler).toHaveBeenCalledOnce();
  });

  it('repopula arrays de relaciones y tolera fallos de REST', async () => {
    const requestHandler = vi.fn(async () => new Response(' {}', { status: 500 }));
    const merged = await mergeData<{ tags: Array<Record<string, unknown>> }>({
      collectionSlug: 'pages',
      data: { tags: [{ id: 1 }, { id: 2 }] },
      initialData: { tags: [] },
      requestHandler,
      serverURL: SERVER,
    });
    expect(merged.tags).toEqual([{ id: 1 }, { id: 2 }]);
    expect(requestHandler).toHaveBeenCalledTimes(2);
  });

  it('cachea relaciones por suscripción: teclas sucesivas no re-piden la misma relación', async () => {
    const requestHandler = vi.fn(async () => new Response(JSON.stringify({ doc: { id: 7, title: 'Loaded' } })));
    const cache = createMergeCache<{ title?: string; image?: unknown }>();
    const args = {
      callback: vi.fn(),
      initialData: { title: 'Inicial' },
      requestHandler,
      serverURL: SERVER,
      cache,
    };
    await handleMessage({
      ...args,
      event: messageEvent({ type: LIVE_PREVIEW_MESSAGE_TYPE, collection: 'pages', data: { title: 'Uno', image: { id: 7 } } }),
    });
    const second = await handleMessage({
      ...args,
      event: messageEvent({ type: LIVE_PREVIEW_MESSAGE_TYPE, collection: 'pages', data: { title: 'Dos', image: { id: 7 } } }),
    });
    expect(second).toEqual({ title: 'Dos', image: { id: 7, title: 'Loaded' } });
    expect(requestHandler).toHaveBeenCalledOnce();
  });

  it('subscribe descarta merges obsoletos: la tecla más reciente gana aunque su merge tarde', async () => {
    const win = fakeWindow();
    vi.stubGlobal('window', win);
    const callback = vi.fn();
    const requestHandler = vi.fn(async ({ endpoint }: { endpoint: string }) => {
      if (endpoint.endsWith('/1')) {
        await new Promise((resolve) => setTimeout(resolve, 30));
        return new Response(JSON.stringify({ doc: { id: 1, name: 'lento' } }));
      }
      return new Response(JSON.stringify({ doc: { id: 2, name: 'rápido' } }));
    });
    subscribe({ callback, initialData: {}, requestHandler, serverURL: SERVER });
    expect(win.listeners.size).toBe(1);
    const [listener] = win.listeners;
    listener(messageEvent({ type: LIVE_PREVIEW_MESSAGE_TYPE, collection: 'pages', data: { title: 'viejo', author: { id: 1 } } }));
    listener(messageEvent({ type: LIVE_PREVIEW_MESSAGE_TYPE, collection: 'pages', data: { title: 'nuevo', author: { id: 2 } } }));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(callback).toHaveBeenCalledTimes(1);
    expect(callback).toHaveBeenCalledWith({ title: 'nuevo', author: { id: 2, name: 'rápido' } });
  });

  it('handleMessage acumula cambios sucesivos y valida origin', async () => {
    const requestHandler = vi.fn(async () => new Response(JSON.stringify({ doc: { id: 7, title: 'Loaded' } })));
    const args = {
      callback: vi.fn(),
      initialData: { title: 'Inicial' },
      requestHandler,
      serverURL: SERVER,
    };
    // Cache por suscripción: dos vistas distintas no comparten estado mergeado.
    const cache = createMergeCache<{ title?: string; subtitle?: string; image?: unknown }>();
    expect(await handleMessage({
      ...args,
      cache,
      event: messageEvent({ type: LIVE_PREVIEW_MESSAGE_TYPE, data: { title: 'Uno' } }, 'https://otro'),
    })).toBeNull();

    const first = await handleMessage({
      ...args,
      cache,
      event: messageEvent({ type: LIVE_PREVIEW_MESSAGE_TYPE, collection: 'pages', data: { title: 'Uno', image: { id: 7 } } }),
    });
    const second = await handleMessage({
      ...args,
      cache,
      event: messageEvent({ type: LIVE_PREVIEW_MESSAGE_TYPE, collection: 'pages', data: { subtitle: 'Dos' } }),
    });
    expect(first).toEqual({ title: 'Uno', image: { id: 7, title: 'Loaded' } });
    expect(second).toEqual({ title: 'Uno', image: { id: 7, title: 'Loaded' }, subtitle: 'Dos' });

    const other = createMergeCache<{ title?: string; subtitle?: string; image?: unknown }>();
    expect(await handleMessage({
      ...args,
      cache: other,
      event: messageEvent({ type: LIVE_PREVIEW_MESSAGE_TYPE, collection: 'pages', data: { subtitle: 'Dos' } }),
    })).toEqual({ title: 'Inicial', subtitle: 'Dos' });
  });
});

describe('subscribe/unsubscribe (R6.1)', () => {
  it('registra y da de baja el listener', () => {
    const win = fakeWindow();
    vi.stubGlobal('window', win);
    const handler = subscribe({ callback: vi.fn(), initialData: {}, serverURL: SERVER });
    expect(win.listeners.size).toBe(1);
    unsubscribe(handler);
    expect(win.listeners.size).toBe(0);
  });
});
