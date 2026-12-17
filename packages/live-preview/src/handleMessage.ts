import { isLivePreviewEvent } from './isLivePreviewEvent.ts';
import { mergeData } from './mergeData.ts';
import type { SubscribeArgs } from './types.ts';

/**
 * Cache de merges del estado del formulario. Vive por suscripción (ver
 * `subscribe.ts`), no a nivel de módulo: un cache global filtraba el estado
 * de un documento al abrir otro distinto.
 */
export interface MergeCache<T extends object> {
  previousData: T | null;
  /** Relaciones ya pobladas por endpoint+depth+locale (no se re-piden por tecla). */
  relationships: Map<string, Record<string, unknown>>;
}

export function createMergeCache<T extends object>(): MergeCache<T> {
  return { previousData: null, relationships: new Map() };
}

/** Compatibilidad con la API pública: el cache ya no es global. */
export function resetCache(): void {
  // No-op deliberado. Las suscripciones crean su propio cache en `subscribe()`.
}

/** Procesa un mensaje del Admin: mergea, repopula y entrega el dato al callback. */
export async function handleMessage<T extends object>({
  event,
  cache,
  ...args
}: SubscribeArgs<T> & { event: MessageEvent; cache?: MergeCache<T> }): Promise<T | null> {
  if (!isLivePreviewEvent<T>(event, args.serverURL)) return null;
  const incoming = event.data.data;
  if (!incoming) return null;
  const merged = await mergeData<T>({
    ...args,
    collectionSlug: event.data.collection,
    globalSlug: event.data.global,
    locale: event.data.locale,
    data: incoming as Record<string, unknown>,
    initialData: ((cache?.previousData ?? args.initialData) as T),
    relationshipCache: cache?.relationships,
  });
  if (cache) cache.previousData = merged;
  return merged;
}
