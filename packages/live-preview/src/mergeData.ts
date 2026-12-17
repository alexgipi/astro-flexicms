import type { CollectionPopulationRequestHandler } from './types.ts';

export interface MergeDataArgs<T> {
  apiRoute?: string;
  collectionSlug?: string;
  data: Record<string, unknown>;
  depth?: number;
  globalSlug?: string;
  initialData: T;
  locale?: string;
  requestHandler?: CollectionPopulationRequestHandler;
  /** Cache por suscripción de relaciones ya pobladas (evita re-fetch por tecla). */
  relationshipCache?: Map<string, Record<string, unknown>>;
  serverURL: string;
}

export const METHOD_OVERRIDE_HEADER = 'X-Flexicms-HTTP-Method-Override';

/** POST con method override: las opciones de lectura viajan bajo `data`. */
export const defaultCollectionPopulationRequestHandler: CollectionPopulationRequestHandler =
  async ({ apiPath, data, endpoint, serverURL }) =>
    fetch(`${serverURL}${apiPath}/${endpoint}`, {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        [METHOD_OVERRIDE_HEADER]: 'GET',
      },
      body: JSON.stringify({ data }),
    });

const isRelationshipLike = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) &&
  typeof value === 'object' &&
  !Array.isArray(value) &&
  'id' in (value as Record<string, unknown>);

/**
 * R5.2: mergea el estado recibido sobre `initialData` y repopula
 * relationships/uploads vía REST con el mismo `depth` de la petición inicial.
 * Los resultados se cachean en `handleMessage` para que los cambios sucesivos
 * se acumulen (misma mecánica que la referencia).
 */
export async function mergeData<T extends object>({
  apiRoute = '/api',
  collectionSlug,
  data,
  depth = 0,
  globalSlug,
  initialData,
  locale,
  requestHandler = defaultCollectionPopulationRequestHandler,
  relationshipCache,
  serverURL,
}: MergeDataArgs<T>): Promise<T> {
  const merged: Record<string, unknown> = {
    ...(initialData as Record<string, unknown>),
    ...data,
  };
  const populate = async (value: Record<string, unknown>): Promise<Record<string, unknown> | null> => {
    const endpointSlug = value.collection ?? value.relationTo ?? collectionSlug ?? globalSlug;
    if (typeof endpointSlug !== 'string' || endpointSlug === '') return null;
    const endpoint = globalSlug && !collectionSlug
      ? `globals/${globalSlug}`
      : `${encodeURI(endpointSlug)}/${encodeURIComponent(String(value.id))}`;
    const cacheKey = `${endpoint}|${depth}|${locale ?? ''}`;
    const cached = relationshipCache?.get(cacheKey);
    if (cached) return cached;
    try {
      const response = await requestHandler({
        apiPath: apiRoute,
        data: {
          depth,
          ...(locale !== undefined ? { locale } : {}),
        },
        endpoint,
        serverURL,
      });
      if (!response.ok) return null;
      const body = await response.json() as Record<string, unknown>;
      const doc = (body?.doc ?? body) as Record<string, unknown>;
      if (!doc || typeof doc !== 'object') return null;
      relationshipCache?.set(cacheKey, doc);
      return doc;
    } catch {
      return null;
    }
  };

  await Promise.all(
    Object.entries(data).map(async ([key, value]) => {
      if (Array.isArray(value)) {
        const populated = await Promise.all(
          value.map(async (item) => {
            if (!isRelationshipLike(item)) return item;
            return (await populate(item)) ?? item;
          }),
        );
        merged[key] = populated;
      } else if (isRelationshipLike(value)) {
        const doc = await populate(value);
        merged[key] = doc ?? value;
      }
    }),
  );

  return merged as T;
}
