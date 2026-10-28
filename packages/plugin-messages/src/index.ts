import type { FlexiCmsPlugin } from '../../../src/lib/flexi/types';
import { createMessagesPlugin, type MessagesPluginOptions } from './plugin';

export type { MessagesPluginOptions } from './plugin';

/** Adds a small Messages collection to the effective FlexiCMS configuration. */
export function messagesPlugin(options?: MessagesPluginOptions): FlexiCmsPlugin {
	return createMessagesPlugin(options ?? {});
}