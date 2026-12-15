import { createMergeCache, handleMessage } from './handleMessage.ts';
import type { SubscribeArgs } from './types.ts';

/** Registra el listener del frontend y devuelve el handler para poder darlo de baja. */
export function subscribe<T extends object>(
  args: SubscribeArgs<T>,
): (event: MessageEvent) => void {
  // Cache por suscripción: al desmontar el hook o cambiar de documento el
  // estado mergeado se descarta con el handler, sin contaminar otras vistas.
  const cache = createMergeCache<T>();
  const onMessage = (event: MessageEvent): void => {
    void handleMessage<T>({ ...args, cache, event }).then((data) => {
      if (data) args.callback(data);
    });
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('message', onMessage);
  }
  return onMessage;
}
