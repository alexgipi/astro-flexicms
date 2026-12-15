import type {
  DOCUMENT_EVENT_TYPE,
  LIVE_PREVIEW_MESSAGE_TYPE,
} from './constants.ts';

export interface LivePreviewMessageData<T> {
  type: typeof LIVE_PREVIEW_MESSAGE_TYPE | typeof DOCUMENT_EVENT_TYPE;
  version: number;
  /** Handshake del frontend hacia el Admin. */
  ready?: boolean;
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
