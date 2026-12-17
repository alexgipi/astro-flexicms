import { onMount } from 'svelte';
import { ready, subscribe, unsubscribe } from '../index.ts';

export interface UseLivePreviewArgs<T> {
  apiRoute?: string;
  depth?: number;
  initialData: T;
  serverURL: string;
}

/** Hook Svelte 5 espejo de `useLivePreview`: handshake + suscripción + merge. */
export function useLivePreview<T extends object>({
  apiRoute = '/api',
  depth = 0,
  initialData,
  serverURL,
}: UseLivePreviewArgs<T>) {
  let data = $state<T>(initialData);
  let isLoading = $state(false);

  onMount(() => {
    // Declara modo client-side: el Admin envía el form state sin debounce y
    // solo a este modo (en server-side el refresco lo dispara el guardado).
    ready({ serverURL, mode: 'client' });
    // `initialData` ya viene renderizado desde SSR: no hay ninguna petición
    // pendiente en el mount. Marcar isLoading aquí mostraba "Loading…" sobre
    // contenido válido y, si el handshake no llegaba a completarse, lo dejaba
    // visible para siempre. El flag solo representa merges en curso.
    const handler = subscribe<T>({
      apiRoute,
      callback: (next) => {
        data = next;
        isLoading = false;
      },
      depth,
      initialData,
      serverURL,
    });
    return () => unsubscribe(handler);
  });

  return {
    get data() {
      return data;
    },
    get isLoading() {
      return isLoading;
    },
  };
}
