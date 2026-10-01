import type { FlexiCmsPlugin } from '../../../src/lib/flexi/types';
import { createMessagesPlugin } from './plugin';

/** Adds a small Messages collection to the effective FlexiCMS configuration. */
export function messagesPlugin(): FlexiCmsPlugin {
	return createMessagesPlugin();
}
