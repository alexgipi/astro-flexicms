import type {
  DOCUMENT_EVENT_TYPE,
  LIVE_PREVIEW_MESSAGE_TYPE,
} from './constants.ts';

export type LivePreviewMode = 'client' | 'server';

export interface LivePreviewMessageData<T> {
  type: typeof LIVE_PREVIEW_MESSAGE_TYPE | typeof DOCUMENT_EVENT_TYPE;
  version: number;
  /** Handshake del frontend hacia el Admin. */
  ready?: boolean;
  /** Modo que declara el frontend en `ready` (default `server` si se omite). */
  mode?: LivePreviewMode;
  /** ACK mínimo del Admin al `ready` en modo server (sin form state). */
  ack?: boolean;
  /** Estado del formulario (client-side) o doc guardado (server-side). */
  data?: T;
  collection?: string;
  global?: string;
  id?: string | number;
  locale?: string;
  /** draft | autosave | publish (solo eventos de documento). */
  action?: string;
}

export type LivePreviewMessageEvent<T = Record<string, unknown>> = MessageEvent<
  LivePreviewMessageData<T>
>;

export interface CollectionPopulationRequestHandlerArgs {
  apiPath: string;
  data: Record<string, unknown>;
  endpoint: string;
  serverURL: string;
}

export type CollectionPopulationRequestHandler = (
  args: CollectionPopulationRequestHandlerArgs,
) => Promise<Response>;

export interface SubscribeArgs<T> {
  apiRoute?: string;
  callback: (data: T) => void;
  depth?: number;
  initialData: T;
  requestHandler?: CollectionPopulationRequestHandler;
  serverURL: string;
}
